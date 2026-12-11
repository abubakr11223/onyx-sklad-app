"use client";

// Лист профиля (F1): открывается аватаром в верхней панели и ячейкой профиля
// в боковом меню. Внутри — кто вошёл, «Управление» владельца (сотрудники,
// Telegram-бот, импорт, история), язык, оформление (Авто / Светлая / Тёмная)
// и «Выйти». Телефон — лист снизу, шире — диалог (Modal). Esc закрывает.

import { useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import { ButtonSpinner } from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import SegmentedControl from "@/components/ui/SegmentedControl";
import LanguageSwitch from "@/components/LanguageSwitch";
import { Avatar, type ShellUser } from "@/components/shell/shared";
import { HUB_ICONS } from "@/components/shell/hub-icons";
import type { RoleHub } from "@/components/nav-items";
import { logoutSession } from "@/app/login/actions";
import { roleLabel } from "@/lib/role-labels";
import { THEME_PREFS, isThemePref, type ThemePref } from "@/lib/theme";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";
import navDict from "@/i18n/nav";
import twoFactorDict from "@/i18n/two-factor";

declare global {
  interface Window {
    __onyxSetTheme?: (pref: ThemePref) => void;
  }
}

// Выбранная тема живёт в data-theme на <html> (ставит скрипт src/lib/theme.ts).
function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
const readTheme = (): ThemePref => {
  const v = document.documentElement.dataset.theme;
  return isThemePref(v) ? v : "auto";
};

export default function ProfileSheet({
  open,
  onClose,
  user,
  profileHubs,
}: {
  open: boolean;
  onClose: () => void;
  user: ShellUser;
  /** Центры «из профиля» (владелец: «Управление»). */
  profileHubs: RoleHub[];
}) {
  const locale = useLocale();
  const t = hubsDict[locale];
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "auto" as ThemePref);

  return (
    <Modal open={open} onClose={onClose} title={t.profile} labelledById="onyx-profile-title">
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 min-h-11 rounded-full px-3 text-[17px] font-semibold text-honey-ink active:opacity-50 md:right-4 md:top-4"
      >
        {t.close}
      </button>

      <ListSection as="div" className="mb-5" listClassName="bg-travertine">
        <ListRow
          media={<Avatar name={user.name} size={48} />}
          title={<span className="text-[20px] font-semibold">{user.name}</span>}
          subtitle={user.roleName || roleLabel(user.role, locale)}
        />
        {/* T-16 — личные настройки входа (код из Telegram). */}
        <ListRow href="/profil" title={twoFactorDict[locale].profileRow} />
      </ListSection>

      {profileHubs.map((hub) => {
        const Icon = HUB_ICONS[hub.key];
        return (
          <ListSection
            key={hub.key}
            as="div"
            className="mb-5"
            listClassName="bg-travertine"
            title={
              <span className="inline-flex items-center gap-2">
                <Icon width={20} height={20} className="text-honey-ink" />
                {hub.label}
              </span>
            }
          >
            {hub.sections.map((s) => (
              <ListRow
                key={s.href}
                href={s.href}
                external={s.external}
                title={s.label}
                subtitle={s.description}
                media={<s.Icon width={22} height={22} className="text-honey-ink" />}
              />
            ))}
          </ListSection>
        );
      })}

      <div className="mb-5">
        <p className={sectionTitleClass}>{navDict[locale].language}</p>
        <LanguageSwitch tone="light" className="w-full" />
      </div>

      <div className="mb-5">
        <p className={sectionTitleClass}>{t.appearance}</p>
        <SegmentedControl
          label={t.appearance}
          value={theme}
          options={THEME_PREFS.map((p) => ({ value: p, label: t.theme[p] }))}
          onChange={(v) => window.__onyxSetTheme?.(v)}
        />
      </div>

      <form action={logoutSession}>
        <ListSection as="div" className="mb-1" listClassName="bg-travertine">
          <li>
            <LogoutButton label={t.logout} />
          </li>
        </ListSection>
      </form>
    </Modal>
  );
}

/** «Выйти» — пока выход уходит, кнопка заблокирована (двойной тап). */
function LogoutButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className="flex min-h-11 w-full items-center justify-center gap-2 px-4 py-3 text-[17px] font-medium text-carnelian active:bg-ink/10 disabled:opacity-60"
    >
      {pending && <ButtonSpinner />}
      {label}
    </button>
  );
}
