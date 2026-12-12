/**
 * Shared WHMCS-style Support Ticket status definitions, validation, and styling metadata.
 */

export const ADMIN_SETTABLE_TICKET_STATUSES = [
  'OPEN',
  'ANSWERED',
  'CUSTOMER_REPLY',
  'ON_HOLD',
  'IN_PROGRESS',
  'CLOSED',
] as const;

export const ADMIN_REPLY_STATUS_OPTIONS = [
  'ANSWERED',
  'IN_PROGRESS',
  'ON_HOLD',
  'OPEN',
  'CLOSED',
] as const;

export type AdminSettableTicketStatus = (typeof ADMIN_SETTABLE_TICKET_STATUSES)[number];
export type TicketStatusValue = AdminSettableTicketStatus | 'MERGED';

const STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  ANSWERED: 'Answered',
  CUSTOMER_REPLY: 'Customer Reply',
  ON_HOLD: 'On Hold',
  IN_PROGRESS: 'In Progress',
  CLOSED: 'Closed',
  MERGED: 'Merged',
};

export function isValidAdminTicketStatus(status: unknown): status is AdminSettableTicketStatus {
  return (
    typeof status === 'string' &&
    (ADMIN_SETTABLE_TICKET_STATUSES as readonly string[]).includes(status)
  );
}

export function getTicketStatusLabel(status: string, customerView = false): string {
  if (customerView && status === 'CUSTOMER_REPLY') {
    return 'Your Reply';
  }
  return STATUS_LABELS[status] || status;
}

export function getTicketStatusBadgeClasses(status: string, isDark: boolean): string {
  switch (status) {
    case 'OPEN':
      return isDark
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'ANSWERED':
      return isDark
        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
        : 'bg-cyan-50 text-cyan-700 border-cyan-200';
    case 'CUSTOMER_REPLY':
      return isDark
        ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
        : 'bg-orange-50 text-orange-700 border-orange-200';
    case 'ON_HOLD':
      return isDark
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-amber-50 text-amber-700 border-amber-200';
    case 'IN_PROGRESS':
      return isDark
        ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
        : 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'MERGED':
      return isDark
        ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
        : 'bg-purple-50 text-purple-700 border-purple-200';
    case 'CLOSED':
    default:
      return isDark
        ? 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
        : 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
