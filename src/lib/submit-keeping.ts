// Отправка формы БЕЗ авто-сброса React 19.
//
// `<form action={formAction}>` после ответа действия сбрасывает форму: набранное
// в неуправляемых полях пропадает, а управляемые <select> / radio / checkbox
// визуально слетают, хотя в состоянии остаётся прежнее значение (повтор уходит
// с пустым полем). Правило «не терять ввод» — тот же ручной вызов, что в
// BreakForm / IntakeForm / ReserveForm:
//
//   const [state, formAction, pending] = useActionState(action, initial);
//   <form onSubmit={submitKeeping(formAction)}> … <Button type="submit" pending={pending}>
//
// useFormStatus при этом не срабатывает — pending берётся из useActionState.
import { startTransition, type FormEvent } from "react";

export function submitKeeping(formAction: (formData: FormData) => void) {
  return (ev: FormEvent<HTMLFormElement>): void => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };
}
