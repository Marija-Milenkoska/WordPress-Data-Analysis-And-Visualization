import { t, format, setMessages } from "./i18n";
import { parseCSV, convertTable } from "./import";
self.onmessage = async (event: MessageEvent) => {
  setMessages(event.data.messages, event.data.language);
  const { id, kind } = event.data;
  try {
    const progress = (n: number) =>
      self.postMessage({
        id,
        kind,
        type: "progress",
        progress: n,
      });
    progress(5);
    if (kind === "parse") {
      const csv = new TextDecoder("utf-8", {
        fatal: true,
      }).decode(event.data.bytes);
      self.postMessage({
        id,
        kind,
        result: parseCSV(csv, event.data.delimiter, progress),
      });
    } else
      self.postMessage({
        id,
        kind,
        result: convertTable(
          event.data.raw,
          event.data.formats,
          event.data.title,
          event.data.acceptHeaders,
          progress,
        ),
      });
  } catch (error) {
    self.postMessage({
      id,
      kind,
      error: {
        code: "import_failed",
        retryable: true,
        message:
          error instanceof TypeError
            ? t("Датотеката не е UTF-8. Извези CSV UTF-8 и повтори.")
            : (error as Error).message,
      },
    });
  }
};
