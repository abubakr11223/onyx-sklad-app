-- Язык интерфейса сотрудника (docs/i18n.md): переключатель RU | UZ сохраняет
-- выбор в User.locale; при входе с нового устройства cookie onyx_lang ставится
-- из этого поля. Только эти два изменения — остальное, что `migrate dev`
-- предлагал (trgm-индексы, Piece.boundingAreaMm2), — ручные объекты прошлых
-- миграций, их не трогаем.

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('ru', 'uz');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "locale" "Locale" NOT NULL DEFAULT 'ru';
