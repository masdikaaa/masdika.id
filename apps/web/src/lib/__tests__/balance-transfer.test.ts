import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGetUserServicesCommitment = vi.hoisted(() => vi.fn());
vi.mock("@/lib/billing-commitment", () => ({
  getUserServicesCommitment: mockGetUserServicesCommitment,
}));
vi.mock("@/lib/encryption", () => ({
  decryptDeterministic: vi.fn((v: string) => v),
}));

import {
  BalanceTransferError,
  executeBalanceTransferTx,
  maskEmailForDisplay,
} from "../balance-transfer";

describe("Balance Transfer Security & Anti-Manipulation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserServicesCommitment.mockResolvedValue({ totalMonthly: 0 });
  });

  it("masks recipient emails cleanly", () => {
    expect(maskEmailForDisplay("andika@gmail.com")).toBe("an***@gmail.com");
    expect(maskEmailForDisplay("a@b.com")).toBe("***");
  });

  it("rejects invalid amounts and self-transfers", async () => {
    const dummyTx: any = {};
    await expect(
      executeBalanceTransferTx(dummyTx, { senderId: 1, recipientId: 2, amount: 500 })
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT", status: 400 });

    await expect(
      executeBalanceTransferTx(dummyTx, { senderId: 1, recipientId: 2, amount: 1000.5 })
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT", status: 400 });

    await expect(
      executeBalanceTransferTx(dummyTx, { senderId: 1, recipientId: 1, amount: 10000 })
    ).rejects.toMatchObject({ code: "SELF_TRANSFER", status: 400 });
  });

  it("blocks draining balance locked for active service commitments", async () => {
    mockGetUserServicesCommitment.mockResolvedValue({ totalMonthly: 50000 });
    const mockTx: any = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: 1, name: "Sender", email: "s@test.com", role: "USER", balance: 80000, isSuspended: false })
          .mockResolvedValueOnce({ id: 2, name: "Recipient", email: "r@test.com", role: "USER", balance: 0, isSuspended: false }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    };

    await expect(
      executeBalanceTransferTx(mockTx, { senderId: 1, recipientId: 2, amount: 40000 })
    ).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE", status: 402 });

    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 1, isSuspended: false, balance: { gte: 90000 } },
      data: { balance: { decrement: 40000 } },
    });
  });

  it("executes atomic transfer and creates immutable OUT/IN invoices", async () => {
    mockGetUserServicesCommitment.mockResolvedValue({ totalMonthly: 20000 });
    const createManyInvoices = vi.fn().mockResolvedValue({ count: 2 });
    const mockTx: any = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: 5, name: "Andika", email: "a@masdika.id", role: "USER", balance: 100000, isSuspended: false })
          .mockResolvedValueOnce({ id: 9, name: "Andika 2", email: "b@masdika.id", role: "USER", balance: 10000, isSuspended: false })
          .mockResolvedValueOnce({ balance: 50000 }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({ balance: 60000 }),
      },
      invoice: {
        createMany: createManyInvoices,
      },
    };

    const res = await executeBalanceTransferTx(mockTx, {
      senderId: 5,
      recipientId: 9,
      amount: 50000,
      note: "Topup akun kedua",
    });

    expect(res.amount).toBe(50000);
    expect(res.senderBalanceAfter).toBe(50000);
    expect(res.recipientBalanceAfter).toBe(60000);
    expect(res.outInvoiceNumber).toMatch(/^INV-TRF-OUT-/);
    expect(res.inInvoiceNumber).toMatch(/^INV-TRF-IN-/);
    expect(createManyInvoices).toHaveBeenCalledTimes(1);
    const createdRows = createManyInvoices.mock.calls[0][0].data;
    expect(createdRows).toHaveLength(2);
    expect(createdRows[0]).toMatchObject({ userId: 5, type: "BALANCE_TRANSFER", reference: "TRANSFER_OUT", amount: 50000 });
    expect(createdRows[1]).toMatchObject({ userId: 9, type: "BALANCE_TRANSFER", reference: "TRANSFER_IN", amount: 50000 });
  });

  it("blocks transferring balance to ADMIN or SUPER_ADMIN accounts", async () => {
    const mockTx: any = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: 5, name: "Customer", email: "c@masdika.id", role: "USER", balance: 100000, isSuspended: false })
          .mockResolvedValueOnce({ id: 1, name: "Admin", email: "admin@masdika.id", role: "ADMIN", balance: 0, isSuspended: false }),
      },
    };

    await expect(
      executeBalanceTransferTx(mockTx, { senderId: 5, recipientId: 1, amount: 10000 })
    ).rejects.toMatchObject({ code: "RECIPIENT_NOT_CUSTOMER", status: 403 });
  });
});
