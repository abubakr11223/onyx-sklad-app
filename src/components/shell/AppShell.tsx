"use client";

// Оболочка вошедшего сотрудника/партнёра (F1, нативный iOS-вид на Konsta UI):
//   телефон (<768)       — верхняя панель (Navbar iOS) + контент + нижняя
//                          «стеклянная» панель центров (Tabbar);
//   планшет (768–1279)   — боковая панель iPad (центры и разделы) + контент,
//                          без нижней панели;
//   десктоп (≥1280)      — то же, контент не шире 1200px (формы — 760px
//                          задают сами страницы).
// Лист профиля (язык, тема, выход, «Управление» владельца), QR и поиск — здесь же.
// Страницы остаются серверными: приходят сюда как children.

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Nav from "@/components/Nav";
import BottomTabBar from "@/components/BottomTabBar";
import AppNavbar from "@/components/shell/AppNavbar";
import ProfileSheet from "@/components/shell/ProfileSheet";
import QrSheet from "@/components/shell/QrSheet";
import SearchSheet, { OPEN_SEARCH_EVENT } from "@/components/shell/SearchSheet";
import { useRoleHubs, type ShellUser } from "@/components/shell/shared";
import { useShellCounts } from "@/components/shell/useShellCounts";
import PushRegistrar from "@/components/PushRegistrar";
import { QR_ROLES } from "@/lib/hubs";
import Loading from "@/app/loading";
import {
  INSTANT_NAV_ATTR,
  INSTANT_NAV_PLACEHOLDER_DELAY_MS,
  INSTANT_NAV_TIMEOUT_MS,
  instantNavTarget,
} from "@/lib/instant-nav";
import type { Capabilities } from "@/lib/permissions";

export default function AppShell({
  caps,
  user,
  children,
}: {
  caps: Capabilities;
  user: ShellUser;
  children: ReactNode;
}) {
  const { hubs, placement } = useRoleHubs(caps, user.role);
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);
  const staff = QR_ROLES.includes(user.role);
  // Мгновенный отклик меню: куда нажали, пока сервер готовит экран.
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  // Заготовка экрана — только если сервер думает дольше ~150 мс (правка 31 e):
  // на быстрых переходах ничего не мигает.
  const [placeholder, setPlaceholder] = useState(false);
  // Колокольчик и бейджи меню — с сервера после загрузки (страницы их не ждут).
  const counts = useShellCounts(pathname);

  // Переход по ссылке из листа — лист закрывается (адрес сменился).
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    if (pendingPath) setPendingPath(null);
    if (placeholder) setPlaceholder(false);
    if (profileOpen) setProfileOpen(false);
    if (qrOpen) setQrOpen(false);
    if (searchOpen) setSearchOpen(false);
  }

  useEffect(() => {
    // Фаза захвата: раньше, чем Konsta/Next остановят событие.
    const onClick = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const a = el?.closest<HTMLAnchorElement>(`[${INSTANT_NAV_ATTR}] a[href]`);
      if (!a) return;
      const to = instantNavTarget(a.href, window.location.href, {
        button: e.button,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        target: a.getAttribute("target"),
        download: a.hasAttribute("download"),
      });
      if (to) setPendingPath(to);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Переход не случился (нет сети, ошибка) — вернуть прежний экран.
  useEffect(() => {
    if (!pendingPath) return;
    const show = setTimeout(() => setPlaceholder(true), INSTANT_NAV_PLACEHOLDER_DELAY_MS);
    const t = setTimeout(() => {
      setPendingPath(null);
      setPlaceholder(false);
    }, INSTANT_NAV_TIMEOUT_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(t);
    };
  }, [pendingPath]);

  // Qidiruv: «Сегодня»dagi qator (hodisa), ⌘K / Ctrl+K va «/» (klaviatura bilan).
  useEffect(() => {
    if (!staff) return;
    const open = () => setSearchOpen(true);
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_SEARCH_EVENT, open);
      window.removeEventListener("keydown", onKey);
    };
  }, [staff]);

  return (
    <>
      <Nav caps={caps} user={user} counts={counts} pendingPath={pendingPath} onOpenProfile={() => setProfileOpen(true)} />
      <div className="onyx-shell-content flex min-h-screen flex-col pb-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom)+1rem)] md:pb-8 md:pl-[var(--onyx-sidebar-w)]">
        <AppNavbar
          user={user}
          placement={placement}
          showQr={staff}
          showSearch={staff}
          unread={counts.unread}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenQr={() => setQrOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        {/* Сервер готовит новый экран дольше 150 мс — заготовка ПОВЕРХ старого
            экрана (под шапкой и меню). Старый экран не прячется: его высота и
            прокрутка не сбрасываются, а если переход не случится — он на месте. */}
        {pendingPath && placeholder && (
          <div
            className="fixed inset-x-0 bottom-0 top-[var(--onyx-navbar-h)] z-[15] overflow-hidden bg-travertine md:left-[var(--onyx-sidebar-w)]"
            data-nav-pending
          >
            <div className="mx-auto w-full max-w-[1200px]">
              <Loading />
            </div>
          </div>
        )}
        <div className="mx-auto w-full max-w-[1200px] flex-1">{children}</div>
      </div>
      <BottomTabBar caps={caps} user={user} counts={counts} pendingPath={pendingPath} />
      <ProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        profileHubs={hubs.filter((h) => !h.tab && h.key !== "today")}
      />
      <QrSheet open={qrOpen} onClose={() => setQrOpen(false)} />
      {staff && <SearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />}
      <PushRegistrar />
    </>
  );
}
