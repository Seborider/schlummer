import SwiftUI
import WidgetKit

@main
struct SchlummerApp: App {
    var body: some Scene { WindowGroup { SetupView() } }
}

/// The app only connects the widget to your server. Everything else happens in the web app.
struct SetupView: View {
    @State private var url = Settings.serverURL?.absoluteString ?? "https://"
    @State private var token = Settings.token ?? ""
    @State private var status: String?
    @State private var ok = false
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://schlummer.tailnet.ts.net", text: $url)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Widget-Schlüssel", text: $token)
                } header: {
                    Text("Server")
                } footer: {
                    Text("Den Schlüssel erzeugst du in der Web-App unter Einstellungen → iPhone-Widget. Das iPhone braucht eine aktive Tailscale-Verbindung.")
                }
                Section {
                    Button(busy ? "Prüfe …" : "Speichern und testen") { Task { await save() } }.disabled(busy)
                    if let status { Text(status).foregroundStyle(ok ? .green : .red) }
                }
                if let u = Settings.serverURL, ok {
                    Section { Link("Web-App öffnen", destination: u) }
                }
            }
            .navigationTitle("Schlummer")
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        guard let u = URL(string: url.trimmingCharacters(in: .whitespaces)), u.scheme == "https" else {
            ok = false; status = "Bitte eine https-Adresse eingeben."; return
        }
        Settings.serverURL = u
        Settings.token = token.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let s = try await API.fromSettings().state()
            ok = true
            status = "Verbunden mit \(s.child)."
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            ok = false
            status = error.localizedDescription
        }
    }
}
