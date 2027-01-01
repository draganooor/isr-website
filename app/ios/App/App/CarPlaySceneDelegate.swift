import CarPlay
import UIKit

/// The app's screen in the car (Apple CarPlay, Dragan 01.01.2027): one row with the live stream and what is on right now.
/// Tapping it starts the radio and opens CarPlay's own player. Works without the phone in the hand: the car may start the
/// app before the website in it has loaded, so the stream address and the current track come from here.
final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
    private let radio = RadioPlayer.shared
    private var controller: CPInterfaceController?
    private var timer: Timer?
    private let logo = UIImage(named: "CarLogo")
    private lazy var live = CPListItem(text: "Ibiza Stardust Radio", detailText: "Live", image: logo)
    private var shown: UIImage?

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect interfaceController: CPInterfaceController) {
        controller = interfaceController
        live.handler = { [weak self] _, done in
            self?.play()
            done()
        }
        live.playingIndicatorLocation = .trailing
        let list = CPListTemplate(title: "Ibiza Stardust Radio", sections: [CPListSection(items: [live])])
        interfaceController.setRootTemplate(list, animated: false, completion: nil)
        // never start by itself: the car's own radio goes on until someone taps the row
        radio.onCar = { [weak self] in self?.draw() }
        draw()
        loadTrack()
        timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in self?.loadTrack() }
    }

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        timer?.invalidate()
        timer = nil
        radio.onCar = nil
        controller = nil
    }

    private func play() {
        if !radio.playing {
            if radio.url == nil { radio.url = RadioPlayer.stream }
            radio.start()
        }
        guard let c = controller, !(c.topTemplate is CPNowPlayingTemplate) else { return }
        c.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
    }

    private func draw() {
        live.isPlaying = radio.playing
        // cover of the running set (Dragan 01.01.2027). CarPlay's own player shows it large only on wide screens.
        if let c = radio.coverImage ?? logo, c !== shown {
            shown = c
            live.setImage(c)
        }
        live.setDetailText(radio.text == "Live" ? "Live" : "\(radio.text) – \(radio.title)")
    }

    /// Current track from Radio King, the same source as "Now playing" on the website (index.html, nowPlaying()).
    private func loadTrack() {
        guard let u = URL(string: "https://api.radioking.io/widget/radio/ibiza-stardust-radio-1/track/current") else { return }
        URLSession.shared.dataTask(with: URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)) { [weak self] data, _, _ in
            guard let data = data, let t = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
            // several artists come separated by a zero character
            let artist = (t["artist"] as? String ?? "").split(separator: "\0").joined(separator: ", ")
            // a set without a cover gets the logo, never the cover of the set before
            let cover = (t["cover"] as? String).flatMap { $0.hasPrefix("https://") ? $0 : nil } ?? "https://ibizastardustradio.com/img/logo-512.png"
            DispatchQueue.main.async {
                self?.radio.setInfo(title: t["title"] as? String, text: artist, cover: cover)
            }
        }.resume()
    }
}
