// ============================================================
//  NovaChat: почта через Gmail (lib/mail.js).
//  В .env: SUPPORT_EMAIL и GMAIL_APP_PASSWORD (пароль приложения).
//  Без них почта выключена: код показывается на экране, обращения
//  сохраняются только в data/support.log.
//  Письмо поддержки содержит тему обращения, аккаунт и ответ
//  на почту пользователя, если он её указал.
// ============================================================

const nodemailer = require("nodemailer");

const SENDER = process.env.SUPPORT_EMAIL
  ? process.env.SUPPORT_EMAIL.trim()
  : "";
const APP_PASSWORD = process.env.GMAIL_APP_PASSWORD
  ? process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "")
  : "";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Названия тем в письме. Неизвестная тема попадает в «Другой вопрос»
const TOPIC_TITLES = {
  password: "Забыл пароль",
  hacked: "Взлом аккаунта",
  bug: "Ошибка в приложении",
  other: "Другой вопрос",
};

let transporter = null;

function isConfigured() {
  return Boolean(SENDER && APP_PASSWORD);
}

function getTransporter() {
  if (!isConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: SENDER, pass: APP_PASSWORD },
    });
  }
  return transporter;
}

// Проверка входа в почту при запуске сервера. Возвращает Promise с true или false
function verify() {
  const t = getTransporter();
  if (!t) return Promise.resolve(false);
  return t.verify().then(() => true);
}

// Низкоуровневая отправка. Возвращает false, если почта выключена
async function send(options) {
  const t = getTransporter();
  if (!t) return false;
  const mail = {
    from: '"NovaChat" <' + SENDER + ">",
    to: options.to,
    replyTo: options.replyTo,
    subject: options.subject,
    text: options.text,
  };
  if (options.html) mail.html = options.html;
  await t.sendMail(mail);
  return true;
}

// Код подтверждения регистрации
// Экранирует имя пользователя перед вставкой в HTML
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// HTML-письмо с кодом. Стили inline, внешние картинки не используются
function codeEmailHtml(name, code) {
  const cells = String(code)
    .split("")
    .map(function (d) {
      return (
        "<td style='width:42px;height:52px;background:#eef6f3;border-radius:10px;text-align:center;font-size:26px;font-weight:bold;color:#1f8f7b;font-family:Arial,sans-serif;'>" +
        d +
        "</td>"
      );
    })
    .join("");
  return [
    "<!DOCTYPE html>",
    "<html lang='ru'>",
    "<body style='margin:0;padding:0;background:#eef3f1;'>",
    "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='background:#eef3f1;padding:28px 12px;'>",
    "<tr><td align='center'>",
    "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;'>",
    "<tr><td style='background:#1f8f7b;padding:22px 28px;'>",
    "<table role='presentation' cellpadding='0' cellspacing='0'><tr>",
    "<td style='width:40px;height:40px;background:#ffffff;border-radius:50%;text-align:center;color:#1f8f7b;font-size:22px;font-weight:bold;font-family:Arial,sans-serif;'>N</td>",
    "<td style='padding-left:12px;color:#ffffff;font-size:20px;font-weight:bold;font-family:Arial,sans-serif;'>NovaChat</td>",
    "</tr></table>",
    "</td></tr>",
    "<tr><td style='padding:28px;'>",
    "<p style='margin:0 0 12px;font-size:16px;color:#17212b;'>Здравствуйте, " +
      escapeHtml(name) +
      "!</p>",
    "<p style='margin:0 0 20px;font-size:15px;line-height:1.5;color:#44515e;'>Чтобы подтвердить регистрацию, введите этот код в приложении:</p>",
    "<table role='presentation' cellpadding='0' cellspacing='6' style='margin:0 auto 20px;'><tr>" +
      cells +
      "</tr></table>",
    "<p style='margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b7785;'>Код действует 10 минут. Никому его не сообщайте: сотрудники NovaChat никогда не спрашивают код.</p>",
    "<p style='margin:0;font-size:13px;line-height:1.5;color:#6b7785;'>Если вы не регистрировались в NovaChat, просто проигнорируйте письмо.</p>",
    "</td></tr>",
    "<tr><td style='padding:16px 28px;background:#f5f7f9;font-size:12px;color:#8a94a0;font-family:Arial,sans-serif;'>NovaChat. Письмо отправлено автоматически, отвечать на него не нужно.</td></tr>",
    "</table>",
    "</td></tr></table>",
    "</body>",
    "</html>",
  ].join("\n");
}

function sendCode(to, code, name) {
  const text =
    "Здравствуйте, " +
    name +
    "!\n\n" +
    "Код подтверждения NovaChat: " +
    code +
    "\n\n" +
    "Код действует 10 минут. Если вы не регистрировались в NovaChat, просто проигнорируйте письмо.\n";
  return send({
    to: to,
    subject: "Код подтверждения NovaChat",
    text: text,
    html: codeEmailHtml(name, code),
  });
}

// Обращение в поддержку: письмо на почту поддержки
function sendSupport(entry) {
  const who = entry.username ? "@" + entry.username : "без @username";
  const topic = Object.prototype.hasOwnProperty.call(
    TOPIC_TITLES,
    entry.category,
  )
    ? TOPIC_TITLES[entry.category]
    : TOPIC_TITLES.other;
  const replyTo = EMAIL_RE.test(entry.contact) ? entry.contact : undefined;
  const text =
    "Тема: " +
    topic +
    "\n" +
    "Имя: " +
    (entry.name ? entry.name : "не указано") +
    "\n" +
    "Пользователь: " +
    who +
    "\n" +
    "Аккаунт id: " +
    (entry.userId ? entry.userId : "не вошёл в аккаунт") +
    "\n" +
    "Контакт: " +
    (entry.contact ? entry.contact : "не указан") +
    "\n" +
    "Время: " +
    entry.time +
    "\n\n" +
    entry.text +
    "\n";
  return send({
    to: SENDER,
    replyTo: replyTo,
    subject: "[Поддержка: " + topic + "] " + who,
    text: text,
  });
}

module.exports = { isConfigured, verify, sendCode, sendSupport };
