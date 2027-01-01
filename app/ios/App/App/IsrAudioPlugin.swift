import AVFoundation
import Capacitor
import MediaPlayer
import UIKit

/// Native radio player for the website (app-bridge.js), same interface as the Android IsrAudioPlugin:
///   play({ url, title, text, cover })  start the stream (keeps playing across pages, locked screen, other apps)
///   stop()                             stop it
///   update({ title, text, cover })     new "Now playing" text on the lock screen
///   state()                            { playing, url }
/// Events: "state" { playing, url } after every change (also from the lock screen or headphones), "error" when the
/// stream fails for good.
@objc(IsrAudioPlugin)
public class IsrAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "IsrAudioPlugin"
    public let jsName = "IsrAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise)
    ]

    private let radio = RadioPlayer.shared // the same player as on the CarPlay screen

    override public func load() {
        radio.onState = { [weak self] in
            guard let self = self else { return }
            self.notifyListeners("state", data: self.now())
        }
        radio.onError = { [weak self] in self?.notifyListeners("error", data: [:]) }
    }

    private func now() -> [String: Any] {
        return ["playing": radio.playing, "url": radio.url ?? ""]
    }

    private func readInfo(_ call: CAPPluginCall) {
        radio.setInfo(title: call.getString("title"), text: call.getString("text"), cover: call.getString("cover"))
    }

    @objc func play(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), url.hasPrefix("https://") else {
            call.reject("https stream url missing")
            return
        }
        DispatchQueue.main.async {
            self.radio.url = url
            self.readInfo(call)
            self.radio.start()
            call.resolve(self.now())
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.radio.stop()
            call.resolve(self.now())
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.readInfo(call)
            call.resolve(self.now())
        }
    }

    @objc func state(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.now()) }
    }
}

/// The live stream in AVPlayer with the lock screen / Control Center player. Main thread only.
/// One player for the website (IsrAudioPlugin) and the car (CarPlaySceneDelegate).
final class RadioPlayer: NSObject {
    static let shared = RadioPlayer()
    /// same address as STREAM_URL on the website, for a start in the car before the website has ever said play
    static let stream = "https://play.radioking.io/ibiza-stardust-radio-1"

    private(set) var playing = false
    var url: String?
    var onState: (() -> Void)?
    var onError: (() -> Void)?
    var onCar: (() -> Void)? // state or track changed, for the CarPlay screen

    private var player: AVPlayer?
    private var itemStatus: NSKeyValueObservation?
    private var timeControl: NSKeyValueObservation?
    private var retries = 0
    private var attempt = 0 // number of the current connection, so late callbacks of an old one are ignored
    private var resumeAfterInterruption = false

    private(set) var title = "Ibiza Stardust Radio"
    private(set) var text = "Live"
    private var cover: String?
    private var artwork: MPMediaItemArtwork?
    private(set) var coverImage: UIImage? // cover of the running set, also for the CarPlay list

    override init() {
        super.init()
        let nc = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        nc.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: session)
        nc.addObserver(self, selector: #selector(routeChanged(_:)), name: AVAudioSession.routeChangeNotification, object: session)
        nc.addObserver(self, selector: #selector(itemEnded(_:)), name: .AVPlayerItemDidPlayToEndTime, object: nil)
        nc.addObserver(self, selector: #selector(itemEnded(_:)), name: .AVPlayerItemFailedToPlayToEndTime, object: nil)

        let remote = MPRemoteCommandCenter.shared()
        remote.playCommand.addTarget { [weak self] _ in self?.remote(play: true) ?? .commandFailed }
        remote.pauseCommand.addTarget { [weak self] _ in self?.remote(play: false) ?? .commandFailed }
        remote.stopCommand.addTarget { [weak self] _ in self?.remote(play: false) ?? .commandFailed }
        remote.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            return self.remote(play: !self.playing)
        }
        // live radio: nothing to skip or seek
        for c in [remote.nextTrackCommand, remote.previousTrackCommand, remote.skipForwardCommand,
                  remote.skipBackwardCommand, remote.changePlaybackPositionCommand] {
            c.isEnabled = false
        }
    }

    private func remote(play: Bool) -> MPRemoteCommandHandlerStatus {
        guard url != nil else { return .noSuchContent }
        DispatchQueue.main.async { play ? self.start() : self.stop() }
        return .success
    }

    // MARK: play / stop

    func start() {
        retries = 0
        resumeAfterInterruption = false
        guard connect() else {
            stop()
            onError?()
            return
        }
        playing = true
        refreshNowPlaying()
        onState?()
    }

    func stop() {
        guard playing else { return }
        resumeAfterInterruption = false
        halt()
    }

    private func halt() {
        release()
        playing = false
        refreshNowPlaying()
        onState?()
    }

    private func release() {
        attempt += 1
        itemStatus = nil
        timeControl = nil
        player?.pause()
        player?.replaceCurrentItem(with: nil)
        player = nil
    }

    /// Always a fresh connection: a paused live stream would otherwise continue from old audio.
    private func connect() -> Bool {
        release()
        guard let base = url, let u = URL(string: base + (base.contains("?") ? "&" : "?") + "t=\(Int(Date().timeIntervalSince1970 * 1000))") else { return false }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            return false
        }
        let id = attempt
        let item = AVPlayerItem(url: u)
        let p = AVPlayer(playerItem: item)
        p.allowsExternalPlayback = false
        itemStatus = item.observe(\.status) { [weak self] item, _ in
            guard item.status == .failed else { return }
            DispatchQueue.main.async { self?.failed(id) }
        }
        timeControl = p.observe(\.timeControlStatus) { [weak self] p, _ in
            let status = p.timeControlStatus
            DispatchQueue.main.async { self?.timeControlChanged(status, id) }
        }
        player = p
        p.play()
        return true
    }

    private func timeControlChanged(_ status: AVPlayer.TimeControlStatus, _ id: Int) {
        guard id == attempt, playing else { return }
        if status == .playing {
            retries = 0
        } else if status == .waitingToPlayAtSpecifiedRate {
            // stalled (tunnel, change from Wi-Fi to mobile data): connect again if it does not recover by itself
            DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
                guard let self = self, id == self.attempt, self.playing,
                      self.player?.timeControlStatus != .playing else { return }
                self.failed(id)
            }
        }
    }

    private func failed(_ id: Int) {
        guard id == attempt, playing else { return }
        retries += 1
        if retries > 5 {
            halt()
            onError?()
            return
        }
        release()
        let next = attempt
        DispatchQueue.main.asyncAfter(deadline: .now() + Double(retries)) { [weak self] in
            guard let self = self, next == self.attempt, self.playing else { return }
            if !self.connect() { self.halt(); self.onError?() }
        }
    }

    @objc private func itemEnded(_ n: Notification) {
        let item = n.object as? AVPlayerItem
        DispatchQueue.main.async {
            // a live stream only ends on a network break
            guard let item = item, item === self.player?.currentItem else { return }
            self.failed(self.attempt)
        }
    }

    // MARK: phone calls, other apps, headphones

    @objc private func interrupted(_ n: Notification) {
        guard let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        let options = AVAudioSession.InterruptionOptions(rawValue: n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
        DispatchQueue.main.async {
            if type == .began {
                guard self.playing else { return }
                self.halt()
                self.resumeAfterInterruption = true
            } else if self.resumeAfterInterruption {
                self.resumeAfterInterruption = false
                if options.contains(.shouldResume) { self.start() }
            }
        }
    }

    @objc private func routeChanged(_ n: Notification) {
        guard let raw = n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable else { return }
        // headphones unplugged / Bluetooth gone: never go on over the loudspeaker
        DispatchQueue.main.async { self.stop() }
    }

    // MARK: lock screen

    func setInfo(title: String?, text: String?, cover: String?) {
        if let t = title, !t.isEmpty { self.title = t }
        if let t = text, !t.isEmpty { self.text = t }
        if let c = cover, c != self.cover, c.hasPrefix("https://"), let u = URL(string: c) {
            self.cover = c
            URLSession.shared.dataTask(with: u) { [weak self] data, _, _ in
                guard let data = data, let image = UIImage(data: data) else { return }
                DispatchQueue.main.async {
                    guard let self = self, self.cover == c else { return }
                    self.coverImage = image
                    self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                    self.refreshNowPlaying()
                }
            }.resume()
        }
        refreshNowPlaying()
    }

    private func refreshNowPlaying() {
        onCar?()
        let center = MPNowPlayingInfoCenter.default()
        guard url != nil else { return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: text,
            MPMediaItemPropertyAlbumTitle: "Ibiza Stardust Radio",
            MPNowPlayingInfoPropertyIsLiveStream: true,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0
        ]
        if let a = artwork { info[MPMediaItemPropertyArtwork] = a }
        center.nowPlayingInfo = info
        center.playbackState = playing ? .playing : .paused
    }
}
