import UIKit
import WebKit
import Capacitor

final class StartupBridgeViewController: CAPBridgeViewController {
    private enum StartupStage {
        case idle, remote, recovery, failed, handedOff

        var waitingForDocument: Bool { self == .remote || self == .recovery }
    }

    private var stage: StartupStage = .idle
    private var generation = 0
    private var documentGeneration = 0
    private var clockGeneration = 0
    private var documentNonce = UUID().uuidString
    private var observations: [NSKeyValueObservation] = []
    private var deadlineTimer: Timer?
    private var probeTimer: Timer?
    private var deadlineUptime: TimeInterval?
    private var remainingTimeout: TimeInterval = 20
    private var probeInFlight = false
    private var overlay: UIView?
    private let titleLabel = UILabel()
    private let messageLabel = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)
    private let retryButton = UIButton(type: .system)

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = webView else { return }
        installDocumentNonce()

        // Capacitor retains its navigation delegate, routing and process-crash
        // recovery. Observation only helps discover the first rendered document.
        observations = [
            webView.observe(\.isLoading, options: [.new]) { [weak self] _, change in
                DispatchQueue.main.async {
                    if change.newValue == true { self?.documentChanged() }
                    else { self?.probeDocument() }
                }
            },
            webView.observe(\.url, options: [.new]) { [weak self] _, _ in
                DispatchQueue.main.async { self?.documentChanged() }
            },
            webView.observe(\.estimatedProgress, options: [.new]) { [weak self] _, _ in
                DispatchQueue.main.async { self?.probeDocument() }
            }
        ]
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        installStartupOverlay()
        NotificationCenter.default.addObserver(self, selector: #selector(pauseStartupClock),
                                               name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(pauseStartupClock),
                                               name: UIApplication.willResignActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(resumeStartupClock),
                                               name: UIApplication.didBecomeActiveNotification, object: nil)
        // The initial load already started in super.viewDidLoad(). Its nonce
        // was installed in capacitorDidLoad() before that navigation began.
        beginStage(.remote, timeout: 20, prepareNewDocument: false)
        probeDocument()
    }

    deinit {
        deadlineTimer?.invalidate()
        probeTimer?.invalidate()
        NotificationCenter.default.removeObserver(self)
    }

    private func beginStage(_ nextStage: StartupStage, timeout: TimeInterval, prepareNewDocument: Bool = true) {
        guard stage != .handedOff else { return }
        stopClocks()
        generation += 1
        stage = nextStage
        remainingTimeout = timeout
        probeInFlight = false
        if prepareNewDocument {
            documentNonce = UUID().uuidString
            installDocumentNonce()
        }
        showLoading()
        startClocks()
    }

    private func startClocks() {
        guard stage.waitingForDocument, UIApplication.shared.applicationState == .active else { return }
        let attempt = generation
        let clock = clockGeneration
        if deadlineTimer == nil {
            deadlineUptime = ProcessInfo.processInfo.systemUptime + remainingTimeout
            deadlineTimer = Timer.scheduledTimer(withTimeInterval: remainingTimeout, repeats: false) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self = self, self.generation == attempt,
                          self.clockGeneration == clock, self.stage.waitingForDocument else { return }
                    self.deadlineTimer = nil
                    self.deadlineReached()
                }
            }
        }
        if probeTimer == nil {
            probeTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self = self, self.generation == attempt, self.clockGeneration == clock else { return }
                    self.probeDocument()
                }
            }
        }
    }

    private func stopClocks() {
        clockGeneration += 1
        deadlineTimer?.invalidate()
        deadlineTimer = nil
        probeTimer?.invalidate()
        probeTimer = nil
        deadlineUptime = nil
    }

    @objc private func pauseStartupClock() {
        guard stage.waitingForDocument else { return }
        if let deadline = deadlineUptime {
            remainingTimeout = max(1, deadline - ProcessInfo.processInfo.systemUptime)
        }
        stopClocks()
    }

    @objc private func resumeStartupClock() {
        guard stage.waitingForDocument else { return }
        startClocks()
        probeDocument()
    }

    private func deadlineReached() {
        guard UIApplication.shared.applicationState == .active else {
            remainingTimeout = 1
            stopClocks()
            return
        }
        // This deadline never moves with progress or a JavaScript callback.
        // A stalled request or dead WebContent process must still reach recovery.
        if stage == .remote, let recoveryURL = startupRecoveryURL() {
            beginStage(.recovery, timeout: 8)
            webView?.stopLoading()
            webView?.load(URLRequest(url: recoveryURL, timeoutInterval: 8))
        } else {
            showFailure()
        }
    }

    private func startupRecoveryURL() -> URL? {
        guard let configuration = bridge?.config else { return nil }
        if let configured = configuration.errorPathURL { return configured }
        let offlineFile = configuration.appLocation.appendingPathComponent("offline.html")
        guard FileManager.default.fileExists(atPath: offlineFile.path) else { return nil }
        return configuration.localURL.appendingPathComponent("offline.html")
    }

    private func sameOrigin(_ first: URL, _ second: URL) -> Bool {
        func port(_ url: URL) -> Int? {
            url.port ?? (url.scheme == "https" ? 443 : url.scheme == "http" ? 80 : nil)
        }
        return first.scheme?.lowercased() == second.scheme?.lowercased()
            && first.host?.lowercased() == second.host?.lowercased()
            && port(first) == port(second)
    }

    private func documentChanged() {
        guard stage.waitingForDocument else { return }
        // A callback from the previous WebContent process can arrive after a
        // recovery navigation. It must not complete the new document's handoff.
        documentGeneration += 1
        probeInFlight = false
        probeDocument()
    }

    private func installDocumentNonce() {
        guard let remoteURL = bridge?.config.serverURL,
              let remoteURLData = try? JSONEncoder().encode(remoteURL.absoluteString),
              let remoteURLLiteral = String(data: remoteURLData, encoding: .utf8) else { return }
        // Append only our small main-frame script. Removing all user scripts
        // would also remove the scripts that initialize Capacitor's bridge.
        // getServerUrl() points at Capacitor's local asset origin on iOS;
        // recovery needs the configured remote URL rather than that local root.
        let documentScript = """
        window.__yummyGoStartupDocument = '\(documentNonce)';
        window.__yummyGoStartupRemoteURL = \(remoteURLLiteral);
        window.__yummyGoStartupReactReady = false;
        window.addEventListener('yummy-go:startup-ready', function () {
          window.__yummyGoStartupReactReady = true;
        });
        """
        let script = WKUserScript(
            source: documentScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        webView?.configuration.userContentController.addUserScript(script)
    }

    private func probeDocument() {
        guard stage.waitingForDocument, !probeInFlight,
              UIApplication.shared.applicationState != .background,
              let webView = webView, let url = webView.url, let configuration = bridge?.config else { return }
        let isLocalDocument = sameOrigin(url, configuration.localURL)
        guard isLocalDocument || sameOrigin(url, configuration.serverURL) else { return }
        guard let allowedURLsData = try? JSONSerialization.data(withJSONObject: [
            configuration.serverURL.absoluteString, configuration.localURL.absoluteString
        ]), let allowedURLs = String(data: allowedURLsData, encoding: .utf8) else { return }

        let attempt = generation
        let document = documentGeneration
        probeInFlight = true
        // A loading marker proves the independent inline frontend watchdog ran.
        // Merely finding a script tag would also accept CSP/parse failures.
        let script = """
        (function () {
          if (window.__yummyGoStartupDocument !== '\(documentNonce)') return false;
          var allowedURLs = \(allowedURLs);
          function matchesOrigin(target) {
            var expected = document.createElement('a');
            expected.href = target;
            function port(protocol, value) {
              return value || (protocol === 'https:' ? '443' : protocol === 'http:' ? '80' : '');
            }
            return expected.protocol === window.location.protocol &&
              expected.hostname.toLowerCase() === window.location.hostname.toLowerCase() &&
              port(expected.protocol, expected.port) === port(window.location.protocol, window.location.port);
          }
          if (!allowedURLs.some(matchesOrigin)) return false;
          var root = document.documentElement;
          var body = document.body;
          if (!root || !body || body.childElementCount === 0) return false;
          var state = root.getAttribute('data-native-startup');
          if (state === 'loading' || state === 'ready' || state === 'failed' || state === 'unsupported') return true;
          // An older hosted iOS frontend emits React readiness without the
          // independent guard. Keep our deadline until its actual CSS is ready.
          if (!state && matchesOrigin(allowedURLs[0]) && !matchesOrigin(allowedURLs[1]) &&
              window.__yummyGoStartupReactReady === true &&
              window.getComputedStyle(root).getPropertyValue('--yummy-go-styles-ready').replace(/\\s/g, '') === '1') return true;
          return matchesOrigin(allowedURLs[1]) && !!document.getElementById('retry') && !!document.querySelector('main');
        })();
        """
        webView.evaluateJavaScript(script) { [weak self] result, _ in
            DispatchQueue.main.async {
                guard let self = self, self.generation == attempt,
                      self.documentGeneration == document, self.stage.waitingForDocument else { return }
                self.probeInFlight = false
                if (result as? Bool) == true { self.handOffToDocument() }
            }
        }
    }

    private func handOffToDocument() {
        stage = .handedOff
        generation += 1
        stopClocks()
        observations.removeAll()
        NotificationCenter.default.removeObserver(self)
        overlay?.removeFromSuperview()
        overlay = nil
        // Never rearm after handoff: later navigation, resume and payment work
        // belong to the running app and must not trigger an automatic reload.
    }

    private func showFailure() {
        stage = .failed
        generation += 1
        stopClocks()
        probeInFlight = false
        webView?.stopLoading()
        titleLabel.text = "ເປີດ Yummy Go ບໍ່ສຳເລັດ\nYummy Go could not open"
        messageLabel.text = "ກະລຸນາກວດສອບ Wi-Fi ແລ້ວລອງໃໝ່.\nCheck Wi-Fi and try again."
        spinner.stopAnimating()
        retryButton.isHidden = false
        UIAccessibility.post(notification: .screenChanged, argument: titleLabel)
    }

    @objc private func retryStartup() {
        guard stage == .failed else { return }
        beginStage(.remote, timeout: 20)
        // Capacitor's configured URL is authoritative. Never clear login data
        // or derive a retry destination from the failed page's contents.
        loadWebView()
    }

    private func showLoading() {
        titleLabel.text = "ກຳລັງເປີດ Yummy Go\nOpening Yummy Go"
        messageLabel.text = "ກຳລັງເຊື່ອມຕໍ່ ກະລຸນາລໍຖ້າ.\nConnecting to your POS. Please wait."
        retryButton.isHidden = true
        spinner.startAnimating()
    }

    private func installStartupOverlay() {
        let container = UIView()
        container.backgroundColor = .systemBackground
        container.accessibilityIdentifier = "native-startup-overlay"
        container.accessibilityViewIsModal = true
        container.translatesAutoresizingMaskIntoConstraints = false

        titleLabel.font = .preferredFont(forTextStyle: .headline)
        titleLabel.textColor = .label
        titleLabel.accessibilityIdentifier = "native-startup-title"
        titleLabel.accessibilityTraits.insert(.header)
        messageLabel.font = .preferredFont(forTextStyle: .body)
        messageLabel.textColor = .secondaryLabel
        messageLabel.accessibilityIdentifier = "native-startup-message"
        for label in [titleLabel, messageLabel] {
            label.numberOfLines = 0
            label.textAlignment = .center
            label.adjustsFontForContentSizeCategory = true
        }

        var buttonConfiguration = UIButton.Configuration.filled()
        buttonConfiguration.title = "ລອງໃໝ່ / Try again"
        buttonConfiguration.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24)
        retryButton.configuration = buttonConfiguration
        retryButton.accessibilityIdentifier = "native-startup-retry"
        retryButton.addTarget(self, action: #selector(retryStartup), for: .touchUpInside)
        spinner.accessibilityIdentifier = "native-startup-spinner"

        let stack = UIStackView(arrangedSubviews: [spinner, titleLabel, messageLabel, retryButton])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stack)
        view.addSubview(container)
        NSLayoutConstraint.activate([
            container.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            container.topAnchor.constraint(equalTo: view.topAnchor),
            container.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            stack.centerXAnchor.constraint(equalTo: container.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: container.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: container.safeAreaLayoutGuide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: container.safeAreaLayoutGuide.trailingAnchor, constant: -24),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 440),
            titleLabel.widthAnchor.constraint(equalTo: stack.widthAnchor),
            messageLabel.widthAnchor.constraint(equalTo: stack.widthAnchor),
            retryButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
        overlay = container
    }
}
