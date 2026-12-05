/** Bietet Text als Datei zum Herunterladen an (z. B. CSV), ohne Server-Umweg. */
export function downloadText(
  content: string | Blob,
  filename: string,
  type = 'text/csv;charset=utf-8',
): void {
  const blob =
    content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
