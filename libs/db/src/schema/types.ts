/** Checkliste bei Ausgabe und Rückgabe (JSONB in `handover_protocols.checklist`). */
export type HandoverChecklist = Array<{
  /** z. B. "Ladegerät", "Hülle", "Display ohne Kratzer" */
  label: string;
  accessoryId?: string;
  checked: boolean;
  note?: string;
}>;
