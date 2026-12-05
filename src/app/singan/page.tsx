// Бывший «Бой по фото» (§5.5b): фото и контур делались в Telegram-боте, а
// размеры — здесь по ссылке `?d=`. Теперь весь бой — фото, контур ИИ, замеры —
// в одном месте, на странице «Разбить». Старые ссылки из бота ведут туда.

import { redirect } from "next/navigation";

export default function SinganPage(): never {
  redirect("/razbit");
}
