"use client";

// Оболочка вошедшего сотрудника/партнёра (F1, нативный iOS-вид на Konsta UI):
//   телефон (<768)       — верхняя панель (Navbar iOS) + контент + нижняя
//                          «стеклянная» панель центров (Tabbar);
//   планшет (768–1279)   — боковая панель iPad (центры и разделы) + контент,
//                          без нижней панели;
//   десктоп (≥1280)      — то же, контент не шире 1200px (формы — 760px
//                          задают сами страницы).
// Лист профиля (язык, тема, выход, «Управление» владельца) и QR — здесь же.
// Страницы остаются серверными: приходят сюда как children.

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Nav from "@/components/Nav";
import BottomTabBar from "@/components/BottomTabBar";
import AppNavbar from "@/components/shell/AppNavbar";
import ProfileSheet from "@/components/shell/ProfileSheet";
import QrSheet from "@/components/shell/QrSheet";
import { useRoleHubs, type ShellUser } from "@/components/shell/shared";
import { QR_ROLES } from "@/lib/hubs";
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
  const [openedAt, setOpenedAt] = useState(pathname);

  // Переход по ссылке из листа — лист закрывается (адрес сменился).
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    if (profileOpen) setProfileOpen(false);
    if (qrOpen) setQrOpen(false);
  }

  return (
    <>
      <Nav caps={caps} user={user} onOpenProfile={() => setProfileOpen(true)} />
      <div className="onyx-shell-content flex min-h-screen flex-col pb-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom)+1rem)] md:pb-8 md:pl-[var(--onyx-sidebar-w)]">
        <AppNavbar
          user={user}
          placement={placement}
          showQr={QR_ROLES.includes(user.role)}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenQr={() => setQrOpen(true)}
        />
        <div className="mx-auto w-full max-w-[1200px] flex-1">{children}</div>
      </div>
      <BottomTabBar caps={caps} user={user} />
      <ProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        profileHubs={hubs.filter((h) => !h.tab && h.key !== "today")}
      />
      <QrSheet open={qrOpen} onClose={() => setQrOpen(false)} />
    </>
  );
}
