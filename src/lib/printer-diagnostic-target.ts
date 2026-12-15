import type { AgentInfo, Printer, PrinterSelfTestInput } from "@/services/printer/types";

// An agent may report no device code (null); a saved printer may not have one at all.
type PrinterOwner = { agent_id?: string | null; device_code?: string | null };

export function printerOwnerMatches(owner: PrinterOwner, agent: PrinterOwner | null | undefined): boolean {
  return Boolean(owner.agent_id?.trim() && owner.device_code?.trim()) &&
    owner.agent_id === agent?.agent_id && owner.device_code === agent?.device_code;
}

export function printerSelfTestOwner(
  owner: PrinterOwner & Pick<Printer, "access_mode">,
  agent: AgentInfo | null | undefined,
): Pick<PrinterSelfTestInput, "access_mode" | "expected_agent_id" | "expected_device_code"> | null {
  if (owner.access_mode !== "INTERNET") return {};
  if (!printerOwnerMatches(owner, agent)) return null;
  return { access_mode: "INTERNET", expected_agent_id: owner.agent_id ?? undefined, expected_device_code: owner.device_code ?? undefined };
}

export function isDesktopOwnedInternetTcpPrinter(printer: Pick<Printer, "access_mode" | "connect_type" | "agent_id" | "print_mode"> | undefined): boolean {
  return printer?.access_mode === "INTERNET" && printer.connect_type.toLowerCase() === "tcp" &&
    printer.print_mode !== "mobile_wifi" && printer.print_mode !== "sunmi_builtin" &&
    printer.agent_id !== "mobile" && printer.agent_id !== "sunmi-native";
}
