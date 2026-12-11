// Plain module (без «use server») — состояние формы клиента для useActionState.
// В модуле с «use server» каждый экспорт обязан быть async-функцией, поэтому
// тип и начальное значение живут здесь.

export type ClientFormState = {
  /** Ошибки полей (ключ = name поля) и `form` — ошибка всей формы. */
  errors: Record<string, string>;
  /** Телефон уже у другой карточки — ссылка «Открыть карточку». */
  duplicate: { id: string; name: string } | null;
  /** Есть клиент с таким именем: следующий нажим «Добавить» создаёт. */
  sameName: boolean;
};

export function emptyClientFormState(): ClientFormState {
  return { errors: {}, duplicate: null, sameName: false };
}
