import CetusRemoteKit
import SwiftUI

struct SettingsView: View {
    @Environment(RemoteStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var pairing = false
    @State private var forgetting: PairedHost?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Group {
                        ForEach(store.hosts) { host in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(host.macName)
                                    Text("Paired \(host.pairedAt, format: .dateTime.year().month().day())")
                                        .font(Theme.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if host.sid == store.selectedHostId {
                                    Image(systemName: "checkmark").foregroundStyle(Theme.accent)
                                }
                            }
                            .contentShape(Rectangle())
                            .onTapGesture { store.selectedHostId = host.sid }
                            .swipeActions {
                                Button("Forget", role: .destructive) { forgetting = host }
                            }
                        }
                        Button("Pair Another Mac…", systemImage: "qrcode.viewfinder") { pairing = true }
                            .foregroundStyle(Theme.accent)
                    }
                    .themedRows()
                } header: {
                    Text("Macs").listNote()
                } footer: {
                    Text("Messages travel end-to-end encrypted through relay.cetus.run, which only forwards ciphertext. To revoke this iPhone from the Mac, use Cetus → Settings → Remote Access.").listNote()
                }
                if store.hosts.count >= 2 { LinkMacsSection() }
                NotificationSettingsSection()
                Section {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                        .themedRows()
                } header: {
                    Text("About").listNote()
                }
            }
            .themedList()
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .sheet(isPresented: $pairing) { NavigationStack { PairView() } }
            .confirmationDialog(
                "Forget \(forgetting?.macName ?? "this Mac")?",
                isPresented: Binding(get: { forgetting != nil }, set: { if !$0 { forgetting = nil } }),
                titleVisibility: .visible
            ) {
                Button("Forget", role: .destructive) {
                    if let h = forgetting { store.forget(h) }
                }
            } message: {
                Text("You'll need to scan the QR code again to reconnect.")
            }
        }
    }
}

/// Which pushes the paired Macs send this iPhone.
private struct NotificationSettingsSection: View {
    @Environment(\.openURL) private var openURL
    @Bindable private var push = PushCenter.shared

    var body: some View {
        Section {
            Group {
                if push.authorization == .denied {
                    Button("Turn On in iOS Settings", systemImage: "bell.slash") {
                        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                    }
                } else {
                    Toggle("Approvals & questions", isOn: $push.approvals)
                    Toggle("Finished tasks", isOn: $push.finished)
                    Toggle("Mute While Mac Is Online", isOn: $push.quietWhenMacActive)
                }
            }
            .themedRows()
        } header: {
            Text("Notifications").listNote()
        } footer: {
            Text("Your Mac notifies this iPhone when an agent is waiting on you or a run finishes, unless Cetus is open here. With Mute While Mac Is Online, this iPhone stays quiet until your Mac is locked, its screen is off or it hasn't been used for 10 minutes. Then you're notified only about approvals and questions still waiting, and runs that finished while you were away. Notification text is encrypted on your Mac; only this iPhone can read it.").listNote()
        }
        .task { await push.refreshAuthorization() }
    }
}

/// Introduce the paired Macs to each other (see MacLinker).
private struct LinkMacsSection: View {
    @Environment(RemoteStore.self) private var store
    @AppStorage(MacLinker.enabledKey) private var enabled = true
    @State private var running = false
    @State private var result: String?

    var body: some View {
        Section {
            Toggle("Link My Macs", isOn: $enabled).themedRows()
            Button {
                Task { await linkNow() }
            } label: {
                HStack {
                    Label("Link Now", systemImage: "link")
                    Spacer()
                    if running { ProgressView() }
                }
            }
            .disabled(running)
            .themedRows()
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                if let result { Text(result) }
                Text("Every Mac paired with this iPhone also pairs with the others, so you can use one Mac's agents from another. Removing a Mac or revoking a device on any Mac removes it from all of them.")
            }
            .listNote()
        }
    }

    private func linkNow() async {
        running = true
        defer { running = false }
        guard let o = await MacLinker.link(store) else { return }
        if o.reached < o.total {
            let missing = o.total - o.reached
            result = "\(missing) of \(o.total) Macs couldn't be reached. Open Cetus on them with Remote Access on, then try again."
        } else if o.linked == 0 {
            result = "All your Macs are already linked."
        } else {
            result = "Linked \(o.linked) new connection\(o.linked == 1 ? "" : "s")."
        }
    }
}
