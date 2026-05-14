export {};

declare global {
  interface PaymentAddress {
    readonly recipient?: string | null;
    readonly addressLine?: ReadonlyArray<string>;
    readonly postalCode?: string | null;
    readonly city?: string | null;
    readonly country?: string | null;
  }

  interface PaymentResponse {
    readonly shippingAddress?: PaymentAddress | null;
    readonly payerName?: string | null;
    readonly payerEmail?: string | null;
    readonly payerPhone?: string | null;
  }

  interface PaymentRequestOptions {
    requestPayerName?: boolean;
    requestPayerEmail?: boolean;
    requestPayerPhone?: boolean;
    requestShipping?: boolean;
    shippingType?: "shipping" | "delivery" | "pickup";
  }

  interface PaymentRequestConstructor {
    new (
      methodData: PaymentMethodData[],
      details: PaymentDetailsInit,
      options?: PaymentRequestOptions,
    ): PaymentRequest;
  }

  interface Window {
    PaymentRequest: PaymentRequestConstructor;
  }
}
