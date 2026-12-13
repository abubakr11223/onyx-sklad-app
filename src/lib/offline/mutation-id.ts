// Ключ одной записи (продажа, отгрузка, бой, разрез): сервер по нему держит
// квитанцию MutationReceipt, поэтому повторная отправка — та же запись, не
// вторая. Минтуется на монтирование формы; новый — после успеха.

export function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
