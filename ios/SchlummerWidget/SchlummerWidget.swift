import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    let date: Date
    let state: WidgetState?
    let stale: Bool
    let error: String?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry {
        Entry(date: .now, state: WidgetState(child: "", state: "day", running: nil,
              next: .init(kind: "NAP", at: Date.now.addingTimeInterval(5400).timeIntervalSince1970 * 1000, windowStart: 0, windowEnd: 0),
              generatedAt: 0), stale: false, error: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Settings.cached.map { Entry(date: .now, state: $0, stale: false, error: nil) } ?? placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let entry: Entry
            do {
                entry = Entry(date: .now, state: try await API.fromSettings().state(), stale: false, error: nil)
            } catch {
                // Offline (e.g. Tailscale off): show the last known state.
                entry = Entry(date: .now, state: Settings.cached, stale: true, error: error.localizedDescription)
            }
            // Refresh at the next predicted event, at the latest after 30 minutes.
            var refresh = Date.now.addingTimeInterval(30 * 60)
            if let at = entry.state?.next.map({ WidgetState.date($0.at) }), at > .now.addingTimeInterval(60) { refresh = min(refresh, at) }
            completion(Timeline(entries: [entry], policy: .after(refresh)))
        }
    }
}

private let lilac = Color(red: 0.643, green: 0.635, blue: 0.973)
private let mist = Color(red: 0.624, green: 0.616, blue: 0.796)
private let night = LinearGradient(colors: [Color(red: 0.082, green: 0.078, blue: 0.180), Color(red: 0.114, green: 0.106, blue: 0.251)],
                                   startPoint: .top, endPoint: .bottom)

struct WidgetView: View {
    let entry: Entry
    @Environment(\.widgetFamily) var family

    private var title: String {
        guard let s = entry.state else { return "Schlummer" }
        if s.napRunning { return "Schläft seit" }
        if s.running?.category == "NIGHT_WAKING" { return "Nachts wach" }
        if s.state == "night" { return "Gute Nacht" }
        if s.state == "unknown" { return "Guten Morgen" }
        return s.next?.kind == "NAP" ? "Nickerchen in" : "Schlafenszeit in"
    }

    @ViewBuilder private var big: some View {
        if let r = entry.state?.running {
            Text(WidgetState.date(r.start), style: .timer)
        } else if let n = entry.state?.next, WidgetState.date(n.at) > entry.date {
            Text(timerInterval: entry.date...WidgetState.date(n.at), countsDown: true)
        } else if entry.state?.next != nil {
            Text("jetzt")
        } else {
            Text("–")
        }
    }

    private var subtitle: String? {
        guard let n = entry.state?.next, entry.state?.running == nil else { return nil }
        return "um " + WidgetState.date(n.at).formatted(date: .omitted, time: .shortened)
    }

    private var button: some View {
        Button(intent: ToggleNapIntent()) {
            Label(entry.state?.napRunning == true ? "Aufgewacht" : "Nickerchen", systemImage: entry.state?.napRunning == true ? "sun.horizon.fill" : "moon.zzz.fill")
                .font(.caption.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .tint(lilac)
    }

    var body: some View {
        switch family {
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.caption2)
                big.font(.headline).monospacedDigit()
                if let subtitle { Text(subtitle).font(.caption2) }
            }
            .containerBackground(.clear, for: .widget)
        default:
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.caption).foregroundStyle(mist)
                big.font(.system(size: family == .systemSmall ? 30 : 36, weight: .bold, design: .rounded)).monospacedDigit()
                    .foregroundStyle(.white).minimumScaleFactor(0.6)
                if let subtitle { Text(subtitle).font(.caption).foregroundStyle(mist) }
                if entry.stale { Text("offline").font(.caption2).foregroundStyle(.orange) }
                Spacer(minLength: 0)
                button
            }
            .fontDesign(.rounded)
            .containerBackground(for: .widget) { night }
        }
    }
}

@main
struct SchlummerWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "SchlummerWidget", provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName("Schlummer")
            .description("Nächstes Nickerchen oder Schlafenszeit, Nickerchen per Tipp starten.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}
