// One transfer per layout instance. Nothing is serialized into a URL or browser storage.
export function createPromptDraft() {
  let pending: { text: string; viewKey: string } | undefined;

  return {
    prepare(text: string, viewKey: string) {
      if (pending || !viewKey || !text.trim()) return false;
      pending = { text, viewKey };
      return true;
    },
    consume(viewKey: string | undefined) {
      const draft = pending;
      pending = undefined;
      return draft && draft.viewKey === viewKey ? draft.text : undefined;
    },
    clear() {
      pending = undefined;
    }
  };
}
