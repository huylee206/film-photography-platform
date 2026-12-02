import crypto from "crypto";

export interface PaymentBookingContext {
  bookingId: string;
  transactionRef: string;
  amount: number;
  orderInfo: string;
  ipAddr: string;
}

export interface PaymentResult {
  isValidSignature: boolean;
  isSuccess: boolean;
  transactionRef: string;
  amount: number;
  responseCode: string;
  rawParams: Record<string, string>;
}

/**
 * Strategy Pattern - Interface chung cho các cổng thanh toán (FPDP-9, FPDP-17)
 */
export interface IPaymentStrategy {
  readonly providerName: string;
  createPaymentUrl(ctx: PaymentBookingContext): string;
  verifyCallback(params: Record<string, string>): PaymentResult;
  buildSandboxCallbackParams?(input: {
    transactionRef: string;
    amount: number;
    responseCode?: string;
  }): Record<string, string>;
}

/**
 * Concrete Strategy: VNPay Sandbox (HMAC-SHA512)
 */
export class VNPayPaymentStrategy implements IPaymentStrategy {
  readonly providerName = "VNPAY";
  private readonly tmnCode: string;
  private readonly hashSecret: string;
  private readonly vnpUrl: string;
  private readonly returnUrl: string;

  constructor(config?: {
    tmnCode?: string;
    hashSecret?: string;
    vnpUrl?: string;
    returnUrl?: string;
  }) {
    this.tmnCode = config?.tmnCode || process.env.VNPAY_TMN_CODE || "DEMO_TMN";
    this.hashSecret = config?.hashSecret || process.env.VNPAY_HASH_SECRET || "DEMO_HASH_SECRET";
    this.vnpUrl =
      config?.vnpUrl ||
      process.env.VNPAY_URL ||
      "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    this.returnUrl =
      config?.returnUrl ||
      process.env.VNPAY_RETURN_URL ||
      "http://localhost:4000/api/v1/payments/vnpay-return";
  }

  private formatVNPayDate(date: Date): string {
    const vnTime = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return (
      vnTime.getUTCFullYear().toString() +
      pad(vnTime.getUTCMonth() + 1) +
      pad(vnTime.getUTCDate()) +
      pad(vnTime.getUTCHours()) +
      pad(vnTime.getUTCMinutes()) +
      pad(vnTime.getUTCSeconds())
    );
  }

  private buildSortedQuery(params: Record<string, string>): string {
    return Object.keys(params)
      .filter((key) => params[key] !== undefined && params[key] !== "")
      .sort()
      .map(
        (key) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(params[key]).replace(/%20/g, "+")}`
      )
      .join("&");
  }

  private signHmacSha512(data: string): string {
    return crypto
      .createHmac("sha512", this.hashSecret)
      .update(Buffer.from(data, "utf-8"))
      .digest("hex");
  }

  createPaymentUrl(ctx: PaymentBookingContext): string {
    const vnpParams: Record<string, string> = {
      vnp_Version: "2.1.0",
      vnp_Command: "pay",
      vnp_TmnCode: this.tmnCode,
      vnp_Locale: "vn",
      vnp_CurrCode: "VND",
      vnp_TxnRef: ctx.transactionRef,
      vnp_OrderInfo: ctx.orderInfo,
      vnp_OrderType: "other",
      vnp_Amount: String(Math.round(ctx.amount) * 100),
      vnp_ReturnUrl: this.returnUrl,
      vnp_IpAddr: ctx.ipAddr || "127.0.0.1",
      vnp_CreateDate: this.formatVNPayDate(new Date()),
    };

    const signData = this.buildSortedQuery(vnpParams);
    const secureHash = this.signHmacSha512(signData);
    return `${this.vnpUrl}?${signData}&vnp_SecureHash=${secureHash}`;
  }

  verifyCallback(params: Record<string, string>): PaymentResult {
    const receivedHash = (params.vnp_SecureHash || "").toLowerCase();
    const filteredParams: Record<string, string> = {};

    for (const [key, value] of Object.entries(params)) {
      if (key.startsWith("vnp_") && key !== "vnp_SecureHash" && key !== "vnp_SecureHashType") {
        filteredParams[key] = value;
      }
    }

    const signData = this.buildSortedQuery(filteredParams);
    const expectedHash = this.signHmacSha512(signData).toLowerCase();

    let isValidSignature = false;
    if (receivedHash.length === expectedHash.length && receivedHash.length > 0) {
      isValidSignature = crypto.timingSafeEqual(
        Buffer.from(receivedHash, "utf-8"),
        Buffer.from(expectedHash, "utf-8")
      );
    }

    const responseCode = params.vnp_ResponseCode || "99";
    const transactionStatus = params.vnp_TransactionStatus;
    const isSuccess =
      isValidSignature &&
      responseCode === "00" &&
      (transactionStatus === undefined || transactionStatus === "00");

    return {
      isValidSignature,
      isSuccess,
      transactionRef: params.vnp_TxnRef || "",
      amount: Math.round(Number(params.vnp_Amount || 0) / 100),
      responseCode,
      rawParams: params,
    };
  }

  buildSandboxCallbackParams(input: {
    transactionRef: string;
    amount: number;
    responseCode?: string;
  }): Record<string, string> {
    const code = input.responseCode || "00";
    const params: Record<string, string> = {
      vnp_Amount: String(Math.round(input.amount) * 100),
      vnp_ResponseCode: code,
      vnp_TransactionStatus: code,
      vnp_TxnRef: input.transactionRef,
    };
    const signData = this.buildSortedQuery(params);
    return {
      ...params,
      vnp_SecureHash: this.signHmacSha512(signData),
    };
  }
}