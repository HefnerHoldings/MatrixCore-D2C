const WOOCOMMERCE_URL = process.env.WOOCOMMERCE_URL || "https://royaltan.no";
const CONSUMER_KEY = process.env.WOOCOMMERCE_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.WOOCOMMERCE_CONSUMER_SECRET;
const SUBSCRIPTION_PRODUCT_ID = parseInt(process.env.WOOCOMMERCE_PRODUCT_ID || "0");

interface WooCustomer {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  billing: {
    first_name: string;
    last_name: string;
    address_1: string;
    postcode: string;
    city: string;
    phone: string;
    email: string;
  };
}

export interface OrderData {
  firstName: string;
  lastName: string;
  address: string;
  zipCode: string;
  city: string;
  email: string;
  phone: string;
}

async function wooFetch(endpoint: string, options: RequestInit = {}) {
  if (!CONSUMER_KEY || !CONSUMER_SECRET) {
    throw new Error("WooCommerce API credentials not configured");
  }

  const auth = Buffer.from(`${CONSUMER_KEY}:${CONSUMER_SECRET}`).toString("base64");
  
  const response = await fetch(`${WOOCOMMERCE_URL}/wp-json/wc/v3${endpoint}`, {
    ...options,
    headers: {
      "Authorization": `Basic ${auth}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`WooCommerce API error: ${response.status} - ${error}`);
  }

  return response.json();
}

export async function lookupCustomerByPhone(phone: string): Promise<{
  found: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    address: string;
    zipCode: string;
    city: string;
    email: string;
  };
  error?: string;
}> {
  try {
    const normalizedPhone = phone.replace(/\D/g, "");
    
    if (normalizedPhone.length < 8) {
      return { found: false, error: "Ugyldig telefonnummer" };
    }
    
    let page = 1;
    const perPage = 100;
    let matchingCustomer: WooCustomer | undefined;
    
    while (!matchingCustomer && page <= 10) {
      const customers: WooCustomer[] = await wooFetch(`/customers?per_page=${perPage}&page=${page}`);
      
      if (customers.length === 0) break;
      
      matchingCustomer = customers.find(customer => {
        const billingPhone = customer.billing?.phone?.replace(/\D/g, "") || "";
        return billingPhone === normalizedPhone || 
               billingPhone.endsWith(normalizedPhone) || 
               normalizedPhone.endsWith(billingPhone);
      });
      
      if (customers.length < perPage) break;
      page++;
    }
    
    if (matchingCustomer) {
      return {
        found: true,
        customer: {
          firstName: matchingCustomer.billing.first_name || matchingCustomer.first_name,
          lastName: matchingCustomer.billing.last_name || matchingCustomer.last_name,
          address: matchingCustomer.billing.address_1,
          zipCode: matchingCustomer.billing.postcode,
          city: matchingCustomer.billing.city,
          email: matchingCustomer.billing.email || matchingCustomer.email,
        },
      };
    }

    return { found: false };
  } catch (error) {
    console.error("Error looking up customer:", error);
    return { found: false, error: "Kunne ikke slå opp kunde" };
  }
}

export async function createSubscriptionOrder(orderData: OrderData): Promise<{
  success: boolean;
  orderId?: number;
  orderKey?: string;
  error?: string;
}> {
  try {
    if (!SUBSCRIPTION_PRODUCT_ID || SUBSCRIPTION_PRODUCT_ID === 0) {
      throw new Error("WooCommerce product ID not configured. Set WOOCOMMERCE_PRODUCT_ID environment variable.");
    }

    const order = await wooFetch("/orders", {
      method: "POST",
      body: JSON.stringify({
        payment_method: "invoice",
        payment_method_title: "Faktura",
        set_paid: false,
        billing: {
          first_name: orderData.firstName,
          last_name: orderData.lastName,
          address_1: orderData.address,
          postcode: orderData.zipCode,
          city: orderData.city,
          country: "NO",
          email: orderData.email,
          phone: `+47${orderData.phone}`,
        },
        shipping: {
          first_name: orderData.firstName,
          last_name: orderData.lastName,
          address_1: orderData.address,
          postcode: orderData.zipCode,
          city: orderData.city,
          country: "NO",
        },
        line_items: [
          {
            product_id: SUBSCRIPTION_PRODUCT_ID,
            quantity: 1,
          },
        ],
        meta_data: [
          {
            key: "_subscription_order",
            value: "yes",
          },
          {
            key: "_order_source",
            value: "betakaroten.pro",
          },
        ],
      }),
    });

    return {
      success: true,
      orderId: order.id,
      orderKey: order.order_key,
    };
  } catch (error) {
    console.error("Error creating order:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Kunne ikke opprette ordre",
    };
  }
}

export async function getSubscriptionProducts(): Promise<any[]> {
  try {
    const products = await wooFetch("/products?type=subscription&status=publish");
    return products;
  } catch (error) {
    console.error("Error fetching products:", error);
    return [];
  }
}
