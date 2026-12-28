import { t, format, setMessages } from "./i18n";
import { analyze } from "./analytics";
self.onmessage = (
  event: MessageEvent<{
    csv: string;
    messages?: Record<string, string>;
    language?: string;
    column?: string;
    id: number;
  }>,
) => {
  setMessages(event.data.messages, event.data.language);
  try {
    self.postMessage({
      id: event.data.id,
      result: analyze(event.data.csv, event.data.column),
    });
  } catch (error) {
    self.postMessage({
      id: event.data.id,
      error: error instanceof Error ? error.message : t("Непозната грешка"),
    });
  }
};
