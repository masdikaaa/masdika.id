import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN', 'USER'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const user = auth.user!;
    const { searchParams } = new URL(req.url);
    const fetchAll = searchParams.get('all') === 'true';
    const limitParam = searchParams.get('limit');
    const parsedLimit = limitParam ? parseInt(limitParam, 10) : NaN;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : (fetchAll ? null : 10);
    const perSourceTake = fetchAll ? 200 : (limit ?? 10);

    const [tickets, invoices] = await Promise.all([
      prisma.supportTicket.findMany({
        where: fetchAll ? { userId: user.id } : { userId: user.id, isReadByUser: false },
        orderBy: { updatedAt: 'desc' },
        take: perSourceTake
      }),
      prisma.invoice.findMany({
        where: fetchAll
          ? { userId: user.id }
          : {
              userId: user.id,
              isReadByUser: false,
              OR: [
                { status: 'PENDING' },
                { type: 'BALANCE_TRANSFER', reference: 'TRANSFER_IN' },
              ],
            },
        orderBy: { createdAt: 'desc' },
        take: perSourceTake
      })
    ]);

    let notifications: any[] = [];

    tickets.forEach(ticket => {
      // For all mode, we might include open tickets. We'll label them appropriately.
      let subject = `Ticket Updated: [${ticket.ticketId}]`;
      if (ticket.status === 'ANSWERED') subject = `Ticket Replied: [${ticket.ticketId}]`;
      if (ticket.status === 'CLOSED') subject = `Ticket Closed: [${ticket.ticketId}]`;
      
      notifications.push({
        id: `ticket-${ticket.id}`,
        type: 'TICKET',
        subject,
        name: 'Support Team',
        content: `Your ticket "${ticket.subject}" has been updated. Status: ${ticket.status}`,
        createdAt: ticket.updatedAt,
        link: `/dashboard/tickets/${ticket.ticketId}`,
        isRead: ticket.isReadByUser
      });
    });

    invoices.forEach(invoice => {
      if (invoice.type === 'BALANCE_TRANSFER') {
        let parsed: Record<string, any> = {};
        try {
          parsed = invoice.details ? JSON.parse(invoice.details) : {};
        } catch {
          parsed = {};
        }
        const counterparty = parsed.counterpartyName || parsed.counterpartyEmail || 'another Masdika user';
        const noteSuffix = parsed.note ? ` ("${parsed.note}")` : '';
        const isIncoming = invoice.reference === 'TRANSFER_IN';

        notifications.push({
          id: `invoice-${invoice.id}`,
          type: 'INVOICE',
          subject: isIncoming
            ? `Balance Received: +Rp ${invoice.amount.toLocaleString('id-ID')}`
            : `Balance Sent: -Rp ${invoice.amount.toLocaleString('id-ID')}`,
          name: 'Balance Transfer',
          content: isIncoming
            ? `You received Rp ${invoice.amount.toLocaleString('id-ID')} from ${counterparty}${noteSuffix}.`
            : `You transferred Rp ${invoice.amount.toLocaleString('id-ID')} to ${counterparty}${noteSuffix}.`,
          createdAt: invoice.createdAt,
          link: `/dashboard/billing`,
          isRead: invoice.isReadByUser
        });
        return;
      }

      let subject = `Pending Payment: ${invoice.invoiceNumber}`;
      if (invoice.status === 'PAID') subject = `Payment Successful: ${invoice.invoiceNumber}`;
      if (invoice.status === 'CANCELLED') subject = `Invoice Cancelled: ${invoice.invoiceNumber}`;

      notifications.push({
        id: `invoice-${invoice.id}`,
        type: 'INVOICE',
        subject,
        name: 'Billing',
        content: `Invoice amount: Rp ${invoice.amount.toLocaleString('id-ID')}. Status: ${invoice.status}`,
        createdAt: invoice.createdAt,
        link: `/dashboard/billing`,
        isRead: invoice.isReadByUser
      });
    });

    // Sort combined by date desc
    notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    
    const totalUnread = notifications.length;

    // Limit to requested amount (skip slicing when ?all=true and no explicit limit)
    if (limit !== null) {
      notifications = notifications.slice(0, limit);
    }

    return NextResponse.json({
      notifications,
      totalNotifications: totalUnread
    });
  } catch (error) {
    console.error('Error fetching user notifications:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
