// Тендер T-03 / T-21 — общий контракт форм на useActionState.
//
// Plain module (без "use server": из "use server"-файла можно экспортировать
// только async-функции). Действие возвращает код ошибки (поле или общий) —
// значения формы держит клиентский компонент (контролируемые поля), поэтому
// при ошибке ничего не теряется. Успех — тот же state с ok и новым at:
// клиент по смене at понимает «сохранено» (и очищает форму «Новый …»).

export interface ActionFormState {
  /** Код ошибки из словаря экрана (поле или denied/notfound/failed…); null — нет. */
  error: string | null;
  /** Код успеха (created/saved/…); null — ещё не сохраняли. */
  ok: string | null;
  /** Метка ответа (ms) — различает два одинаковых ответа подряд. */
  at: number;
}

export const EMPTY_FORM_STATE: ActionFormState = { error: null, ok: null, at: 0 };

export function formError(error: string): ActionFormState {
  return { error, ok: null, at: Date.now() };
}

export function formOk(ok: string): ActionFormState {
  return { error: null, ok, at: Date.now() };
}
