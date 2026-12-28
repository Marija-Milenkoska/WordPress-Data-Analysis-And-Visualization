import { __, sprintf } from "@wordpress/i18n";
let messages: Record<string, string> =
  typeof window === "undefined" ? {} : (window.DataScopeWP?.messages ?? {});
let language =
  typeof window === "undefined" ? "mk" : (window.DataScopeWP?.language ?? "mk");
export function setMessages(next: Record<string, string> = {}, locale = "mk") {
  messages = next;
  language = locale === "en" ? "en" : "mk";
}
export function getLanguage() {
  return language;
}
export function getMessages() {
  return messages;
}
export function t(message: string) {
  return messages[message] ?? __(message, "datascope-wp");
}
export function format(message: string, ...values: unknown[]) {
  return (sprintf as (message: string, ...values: unknown[]) => string)(
    t(message),
    ...values,
  );
}
