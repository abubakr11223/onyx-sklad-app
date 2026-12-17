"use client";

// Верхняя панель — Konsta Navbar iOS (F1). Большой заголовок страницы — её
// собственный <h1> (PageHeader / h1.text-display): он и есть Large Title.
// Когда он уезжает под панель при прокрутке, в панели по центру плавно
// появляется тот же заголовок маленьким (как «сжатие» Large Title в iOS).
//
// Слева — круглая «стеклянная» кнопка «Назад» на внутренних страницах:
// если внутри приложения уже был переход — шаг назад по истории, иначе
// (открыли по ссылке) — на родительский раздел/центр (lib/hubs parentHref).
// От 768px разделы — строки бокового меню, поэтому у самих разделов «Назад»
// нет (как в split view iPad), у их подстраниц — есть.
// Справа — поиск и QR (кладовщик, зав. складом, менеджер, владелец) и аватар.
// Безопасная зона сверху (вырез iPhone, строка состояния) — внутри панели.

import NextLink from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Navbar } from "konsta/react";
import { BackChevron, BellIcon, QrIcon, SearchIcon } from "@/components/shell/hub-icons";
import CountBadge from "@/components/shell/CountBadge";
import { Avatar, type ShellUser } from "@/components/shell/shared";
import { isRootPath, parentHref, type HubPlacement } from "@/lib/hubs";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";
import notificationsDict from "@/i18n/notifications";

// Глубина истории внутри приложения: + при переходе, − при «Назад» браузера.
let inAppDepth = 0;
let lastPath: string | null = null;
let popped = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    popped = true;
  });
}

/** Следит за переходами внутри приложения (для кнопки «Назад»). */
function useInAppDepth(pathname: string) {
  useEffect(() => {
    if (lastPath !== null && lastPath !== pathname) {
      if (popped) inAppDepth = Math.max(0, inAppDepth - 1);
      else inAppDepth += 1;
    }
    popped = false;
    lastPath = pathname;
  }, [pathname]);
}

// Планшет/десктоп (≥768px): разделы видны в боковом меню — у них «Назад» нет.
const WIDE = "(min-width: 768px)";
function subscribeWide(cb: () => void) {
  const m = window.matchMedia(WIDE);
  m.addEventListener?.("change", cb);
  return () => m.removeEventListener?.("change", cb);
}
const readWide = () => window.matchMedia(WIDE).matches;
// Десктоп (≥1280px): места хватает — маленький заголовок по центру.
const XL = "(min-width: 1280px)";
function subscribeXl(cb: () => void) {
  const m = window.matchMedia(XL);
  m.addEventListener?.("change", cb);
  return () => m.removeEventListener?.("change", cb);
}
const readXl = () => window.matchMedia(XL).matches;

/** Заголовок страницы для маленькой панели: текст h1 и «виден ли он». */
function usePageTitle(pathname: string, barRef: React.RefObject<HTMLElement | null>) {
  const [title, setTitle] = useState("");
  const [h1Visible, setH1Visible] = useState(true);

  useEffect(() => {
    const root = document.querySelector(".onyx-shell-content");
    if (!root) return;
    let io: IntersectionObserver | null = null;
    let current: Element | null = null;
    let raf = 0;

    const bind = () => {
      raf = 0;
      const h1 = root.querySelector("main h1, h1");
      if (h1 === current) {
        if (h1) setTitle((h1.textContent ?? "").trim());
        return;
      }
      current?.removeAttribute("data-under-bar");
      current = h1;
      io?.disconnect();
      io = null;
      if (!h1) {
        setTitle("");
        setH1Visible(false);
        return;
      }
      setTitle((h1.textContent ?? "").trim());
      const barH = barRef.current?.getBoundingClientRect().height ?? 60;
      io = new IntersectionObserver(
        ([e]) => {
          setH1Visible(e.isIntersecting);
          // Правка №28 — заголовок ушёл под панель: большой (размытый под
          // стеклом) прячем, остаётся один — маленький по центру панели.
          if (e.isIntersecting) e.target.removeAttribute("data-under-bar");
          else e.target.setAttribute("data-under-bar", "");
        },
        { rootMargin: `-${Math.round(barH)}px 0px 0px 0px`, threshold: 0 },
      );
      io.observe(h1);
    };

    raf = requestAnimationFrame(bind);
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(bind);
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      io?.disconnect();
      current?.removeAttribute("data-under-bar");
      if (raf) cancelAnimationFrame(raf);
    };
  }, [pathname, barRef]);

  return { title, showTitle: title !== "" && !h1Visible };
}

export default function AppNavbar({
  user,
  placement,
  showQr,
  showSearch,
  unread = 0,
  onOpenProfile,
  onOpenQr,
  onOpenSearch,
}: {
  user: ShellUser;
  placement: HubPlacement[];
  showQr: boolean;
  showSearch: boolean;
  /** Непрочитанные уведомления — число на колокольчике. */
  unread?: number;
  onOpenProfile: () => void;
  onOpenQr: () => void;
  onOpenSearch: () => void;
}) {
  const locale = useLocale();
  const t = hubsDict[locale];
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const barRef = useRef<HTMLElement>(null);
  useInAppDepth(pathname);
  const { title, showTitle } = usePageTitle(pathname, barRef);
  const wide = useSyncExternalStore(subscribeWide, readWide, () => false);
  const xl = useSyncExternalStore(subscribeXl, readXl, () => false);
  const inSidebar = wide && placement.some((h) => h.sections.includes(pathname));
  const root = inSidebar || isRootPath(pathname, placement);
  const parent = root ? null : parentHref(pathname, placement);

  const glassBtn =
    "grid size-11 place-items-center rounded-full text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:opacity-50";

  return (
    <Navbar
      ref={barRef}
      className="onyx-shell-chrome onyx-navbar"
      // Правка 31 f — справа «пилюля» из 3–4 кнопок. На телефоне и планшете
      // маленький заголовок по центру уходил под неё: там он встаёт между
      // «Назад» и пилюлей и обрезается «…». На десктопе — по центру, но не
      // шире места между пилюлями.
      centerTitle={xl}
      titleClassName={
        xl
          ? "max-w-[calc(100%-26rem)] overflow-hidden text-ellipsis"
          : "min-w-0 flex-1 overflow-hidden text-ellipsis pe-2"
      }
      rightClassName="shrink-0"
      title={
        <span
          aria-hidden={!showTitle}
          className="block truncate transition-opacity duration-200"
          style={{ opacity: showTitle ? 1 : 0 }}
        >
          {title}
        </span>
      }
      left={
        parent ? (
          <NextLink
            href={parent}
            aria-label={t.back}
            title={t.back}
            className={glassBtn}
            onClick={(e) => {
              if (inAppDepth > 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
                e.preventDefault();
                router.back();
              }
            }}
          >
            <BackChevron />
          </NextLink>
        ) : undefined
      }
      right={
        <div className="flex items-center">
          {showSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label={t.search.open}
              title={`${t.search.open} (⌘K)`}
              className={glassBtn}
            >
              <SearchIcon />
            </button>
          )}
          <NextLink
            href="/uvedomleniya"
            aria-label={unread > 0 ? `${notificationsDict[locale].bell}: ${unread}` : notificationsDict[locale].bell}
            title={notificationsDict[locale].bell}
            className={`${glassBtn} relative`}
          >
            <BellIcon />
            <CountBadge n={unread} className="absolute right-0.5 top-0.5" />
          </NextLink>
          {showQr && (
            <button type="button" onClick={onOpenQr} aria-label={t.qrOpen} title={t.qrOpen} className={glassBtn}>
              <QrIcon />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenProfile}
            aria-label={t.openProfile}
            title={user.name}
            className={glassBtn}
          >
            <Avatar name={user.name} size={32} />
          </button>
        </div>
      }
    />
  );
}
