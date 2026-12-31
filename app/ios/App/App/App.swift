import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            // The website stays between status bar and home indicator, the edges show its background colour.
            // (The status-bar plugin can't do this here: SwiftUI resets the size it sets, so it is left out on iOS.)
            CapacitorView()
                .ignoresSafeArea(.keyboard)
                .background(Color(red: 248 / 255, green: 246 / 255, blue: 242 / 255).ignoresSafeArea())
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
