# Rebill a managed subscription

Charges a customer for their [managed subscription](https://developer.fastspring.com/docs/set-up-a-managed-subscription).

This API processes charges immediately and sends notifications to the customer. It is used for managed subscriptions that rely on seller actions for charges, reminders, and deactivation, with no internal subscription date tracking.

For large rebill volumes (e.g., January 1st annual renewals), we recommend to divide workloads into batches and call the endpoint sequentially, waiting for each batch to complete.Partial failures in a batch are detailed in the response for each subscription.


# OpenAPI definition

```json
{
  "openapi": "3.0.1",
  "info": {
    "description": "Sample",
    "version": "1.0",
    "title": "FastSpring API - Subscriptions",
    "contact": {}
  },
  "servers": [
    {
      "url": "https://api.fastspring.com"
    }
  ],
  "security": [
    {
      "auth": []
    }
  ],
  "tags": [
    {
      "name": "Subscriptions",
      "description": "Manage and retrieve subscription details, including creation, updates, cancellations, and retrieving subscription statuses or related information.\n"
    }
  ],
  "paths": {
    "/subscriptions/charge": {
      "post": {
        "summary": "Rebill a managed subscription",
        "tags": [
          "Subscriptions"
        ],
        "operationId": "Rebillmanagedsubscriptioninstance",
        "description": "Charges a customer for their [managed subscription](https://developer.fastspring.com/docs/set-up-a-managed-subscription).\n\nThis API processes charges immediately and sends notifications to the customer. It is used for managed subscriptions that rely on seller actions for charges, reminders, and deactivation, with no internal subscription date tracking.\n\nFor large rebill volumes (e.g., January 1st annual renewals), we recommend to divide workloads into batches and call the endpoint sequentially, waiting for each batch to complete.Partial failures in a batch are detailed in the response for each subscription.\n",
        "deprecated": false,
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ChargeSubscriptionRequest"
              }
            }
          },
          "required": true
        },
        "responses": {
          "200": {
            "description": "OK",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ChargeSubscriptionResponse"
                }
              }
            }
          },
          "400": {
            "description": "Bad Request",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ChargeSubscriptionErrorResponse"
                }
              }
            }
          }
        }
      }
    }
  },
  "components": {
    "securitySchemes": {
      "auth": {
        "type": "http",
        "scheme": "basic"
      }
    },
    "schemas": {
      "ChargeSubscriptionRequest": {
        "type": "object",
        "title": "ChargeSubscriptionRequest",
        "description": "Request schema for charging a subscription.",
        "properties": {
          "subscriptions": {
            "type": "array",
            "description": "List of subscriptions to charge.",
            "items": {
              "type": "object",
              "properties": {
                "subscription": {
                  "type": "string",
                  "description": "Unique identifier of the subscription to charge. We recommended a max of 50 subscription IDs in a request body batch.",
                  "example": "subscription-id"
                }
              }
            }
          }
        }
      },
      "ChargeSubscriptionResponse": {
        "type": "object",
        "title": "ChargeSubscriptionResponse",
        "description": "Response schema for a successful subscription charge.",
        "properties": {
          "subscription": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "subscription": {
                  "type": "string",
                  "description": "Identifier of the charged subscription.",
                  "example": "subscription-id"
                },
                "action": {
                  "type": "string",
                  "description": "Action performed (e.g., subscription.charge).",
                  "example": "subscription.charge"
                },
                "result": {
                  "type": "string",
                  "description": "Result of the charge operation.",
                  "example": "success"
                }
              }
            }
          }
        }
      },
      "ChargeSubscriptionErrorResponse": {
        "type": "object",
        "title": "SubscriptionChargeErrorResponse",
        "description": "Error response schema for an unsuccessful subscription charge.",
        "properties": {
          "subscriptions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "subscription": {
                  "type": "string",
                  "description": "Unique identifier of the subscription that failed to charge.",
                  "example": "subscription-id"
                },
                "action": {
                  "type": "string",
                  "description": "The action performed on the subscription.",
                  "example": "subscription.charge"
                },
                "result": {
                  "type": "string",
                  "description": "The result of the subscription charge attempt.",
                  "example": "error"
                },
                "error": {
                  "type": "object",
                  "properties": {
                    "subscription": {
                      "type": "string",
                      "description": "Description of the error encountered during the subscription charge attempt.",
                      "example": "Renew can only be performed for 'Adhoc' subscriptions."
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```