import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = OnyxBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Capacitor показывает страницу ошибки (server.errorPath, «Onyx не открылся»)
/// на ЛЮБОЙ сорвавшийся переход — даже на отменённый: -999 (новый переход
/// заменил старый, например второе нажатие, пока страница грузится, или
/// перезагрузка Next после обновления сайта) и WebKit 102 (загрузку прервала
/// политика). Это не ошибки — страница на месте. Фильтр их глотает, остальное
/// (нет сети, сервер не ответил) уходит в Capacitor как есть.
class OnyxBridgeViewController: CAPBridgeViewController {
    private var navigationFilter: OnyxNavigationFilter?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = webView,
              let capacitorHandler = webView.navigationDelegate as? WebViewDelegationHandler else { return }
        let filter = OnyxNavigationFilter(capacitor: capacitorHandler)
        navigationFilter = filter // navigationDelegate — weak
        webView.navigationDelegate = filter
    }
}

final class OnyxNavigationFilter: NSObject, WKNavigationDelegate {
    private let capacitor: WebViewDelegationHandler

    init(capacitor: WebViewDelegationHandler) {
        self.capacitor = capacitor
        super.init()
    }

    static func isBenign(_ error: Error) -> Bool {
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return true }
        // WebKitErrorFrameLoadInterruptedByPolicyChange
        if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 { return true }
        return false
    }

    // Всё, чего здесь нет, — прямо в обработчик Capacitor.
    override func responds(to aSelector: Selector!) -> Bool {
        return super.responds(to: aSelector) || capacitor.responds(to: aSelector)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        return capacitor.responds(to: aSelector) ? capacitor : super.forwardingTarget(for: aSelector)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if OnyxNavigationFilter.isBenign(error) { return }
        capacitor.webView(webView, didFail: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if OnyxNavigationFilter.isBenign(error) { return }
        capacitor.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }
}
