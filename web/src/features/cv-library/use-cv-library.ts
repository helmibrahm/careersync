import { useState } from "react";
import type { CVMetadata, CVVersion, CVWrite } from "../../repositories/cv";
import {
  useCvVersionsQuery,
  useCvWriteMutation,
} from "../../repositories/workspace";

export type CVDialog =
  | { kind: "create" }
  | { kind: "edit" | "revision" | "status" | "applications"; row: CVVersion };
export const blankCV: CVMetadata = {
  name: "",
  label: "",
  category: "",
  filename: "",
  notes: "",
};

export function useCVLibrary() {
  const [status, setStatus] = useState<"all" | "active" | "retired">("active");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<CVDialog>();
  const [notice, setNotice] = useState("");
  const list = useCvVersionsQuery(
    { status, search },
    { refetchOnMountOrArgChange: true },
  );
  const [write, mutation] = useCvWriteMutation();
  const rows = [...(list.currentData ?? [])].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) || a.name.localeCompare(b.name),
  );
  function open(value?: CVDialog) {
    mutation.reset();
    setNotice("");
    setDialog(value);
  }
  async function save(command: CVWrite, message: string) {
    const result = await write(command);
    if ("data" in result) {
      setDialog(undefined);
      setNotice(message);
    }
  }
  const error =
    mutation.error && "message" in mutation.error
      ? mutation.error.message
      : mutation.isError
        ? "Could not save this CV version."
        : undefined;
  return {
    state: {
      status,
      search,
      dialog,
      rows,
      list,
      busy: mutation.isLoading,
      error,
      notice,
    },
    events: { setStatus, setSearch, open, save },
  };
}
