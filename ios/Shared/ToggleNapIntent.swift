import AppIntents
import WidgetKit

/// Runs inside the widget extension: starts a nap, or ends the running one, without opening the app.
struct ToggleNapIntent: AppIntent {
    static let title: LocalizedStringResource = "Nickerchen starten oder beenden"
    static let description = IntentDescription("Startet ein Nickerchen oder beendet das laufende.")

    func perform() async throws -> some IntentResult {
        let api = try API.fromSettings()
        let current = try await api.state() // fresh: the other parent may have changed something
        try await api.nap(start: !current.napRunning)
        _ = try? await api.state()
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
