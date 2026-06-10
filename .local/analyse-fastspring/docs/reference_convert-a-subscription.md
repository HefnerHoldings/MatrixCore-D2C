# Convert a subscription

Creates a session that allows a buyer to reactivate a trial subscription and convert it to a paid subscription.

**Preconditions:**

- The subscription is a trial without any payment method added.
- The subscription was deactivated because the trial period ended without a payment method being added.
- The subscription conversion period is still active.
- Conversion is enabled for the subscription.
- The reactivation request is made within the allowed conversion period: Deactivation date + conversion days <= API call date.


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
    "/subscriptions/{subscription_id}/convert": {
      "post": {
        "summary": "Convert a subscription",
        "tags": [
          "Subscriptions"
        ],
        "operationId": "ConvertExpiredTrialWithoutPaymentMethod",
        "description": "Creates a session that allows a buyer to reactivate a trial subscription and convert it to a paid subscription.\n\n**Preconditions:**\n\n- The subscription is a trial without any payment method added.\n- The subscription was deactivated because the trial period ended without a payment method being added.\n- The subscription conversion period is still active.\n- Conversion is enabled for the subscription.\n- The reactivation request is made within the allowed conversion period: Deactivation date + conversion days <= API call date.\n",
        "parameters": [
          {
            "name": "subscription_id",
            "in": "path",
            "required": true,
            "description": "Unique identifier for the subscription.",
            "schema": {
              "type": "string",
              "example": "1abc2DE_FGhIjKLm3NoPQR"
            }
          }
        ],
        "deprecated": false,
        "responses": {
          "200": {
            "description": "OK",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ConvertExpiredTrialWithoutPaymentMethodResponse"
                }
              }
            }
          },
          "400": {
            "description": "Bad Request",
            "content": {
              "application/json": {
                "schema": {
                  "oneOf": [
                    {
                      "$ref": "#/components/schemas/UnableFindErrorResponse"
                    },
                    {
                      "$ref": "#/components/schemas/UnableReactivateErrorResponse"
                    },
                    {
                      "$ref": "#/components/schemas/OnlyCanceledErrorResponse"
                    },
                    {
                      "$ref": "#/components/schemas/OnlyDeactivatedErrorResponse"
                    }
                  ]
                },
                "examples": {
                  "UnableToFindSubscriptionExample": {
                    "summary": "Unable to Find Subscription Error",
                    "value": {
                      "action": "subscription.convert",
                      "result": "error",
                      "error": {
                        "subscription.convert": "Unable to find subscription."
                      }
                    }
                  },
                  "UnableToReactivateSubscriptionExample": {
                    "summary": "Unable to Reactivate Subscription Error",
                    "value": {
                      "action": "subscription.convert",
                      "result": "error",
                      "error": {
                        "subscription.convert": "Unable to reactivate. Please specify a subscription where payment was not collected."
                      }
                    }
                  },
                  "OnlyCanceledSubscriptionExample": {
                    "summary": "Only Canceled Subscriptions Error",
                    "value": {
                      "action": "subscription.convert",
                      "result": "error",
                      "error": {
                        "subscription.convert": "Only canceled subscriptions can be reactivated."
                      }
                    }
                  },
                  "OnlyDeactivatedSubscriptionExample": {
                    "summary": "Only Deactivated Subscriptions Error",
                    "value": {
                      "action": "subscription.convert",
                      "result": "error",
                      "error": {
                        "subscription.convert": "Only deactivated subscriptions can be reactivated."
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
  },
  "components": {
    "securitySchemes": {
      "auth": {
        "type": "http",
        "scheme": "basic"
      }
    },
    "schemas": {
      "ConvertExpiredTrialWithoutPaymentMethodResponse": {
        "type": "object",
        "description": "Response schema for reactivating a trial subscription.",
        "properties": {
          "id": {
            "type": "string",
            "description": "Unique identifier for the reactivation session.",
            "example": "1665462758431"
          },
          "currency": {
            "type": "string",
            "description": "The currency used for the subscription.",
            "example": "USD"
          },
          "expires": {
            "type": "integer",
            "format": "int64",
            "description": "Timestamp (in milliseconds) when the session expires.",
            "example": 1665549158235
          },
          "order": {
            "type": "string",
            "nullable": true,
            "description": "Unique identifier for the order, if any.",
            "example": null
          },
          "account": {
            "type": "string",
            "description": "Unique identifier for the buyer's account.",
            "example": "abCdE1FGH2Hij3KLMnOpqR"
          },
          "subtotal": {
            "type": "number",
            "format": "double",
            "description": "Subtotal amount for the subscription.",
            "example": 14.99
          },
          "items": {
            "type": "array",
            "description": "List of items associated with the subscription.",
            "items": {
              "type": "object",
              "properties": {
                "product": {
                  "type": "string",
                  "description": "Unique identifier to reference a specific product, also known as the product path ID.",
                  "example": "monthly-magazine"
                },
                "quantity": {
                  "type": "integer",
                  "description": "Quantity of the product.",
                  "example": 1
                }
              }
            }
          }
        }
      },
      "UnableFindErrorResponse": {
        "title": "Unable to Find Subscription Error",
        "type": "object",
        "description": "Error response when the subscription cannot be found.",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action being performed.",
            "example": "subscription.convert"
          },
          "result": {
            "type": "string",
            "description": "Result of the action.",
            "example": "error"
          },
          "error": {
            "type": "object",
            "description": "Details about the error encountered.",
            "properties": {
              "subscription.convert": {
                "type": "string",
                "description": "Error message indicating that the subscription could not be found.",
                "example": "Unable to find subscription."
              }
            }
          }
        }
      },
      "UnableReactivateErrorResponse": {
        "title": "Unable to Reactivate Subscription Error",
        "type": "object",
        "description": "Error response when attempting to reactivate a subscription where payment was collected.",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action being performed.",
            "example": "subscription.convert"
          },
          "result": {
            "type": "string",
            "description": "Result of the action.",
            "example": "error"
          },
          "error": {
            "type": "object",
            "description": "Details about the error encountered.",
            "properties": {
              "subscription.convert": {
                "type": "string",
                "description": "Error message indicating that reactivation is not possible due to payment collection.",
                "example": "Unable to reactivate. Please specify a subscription where payment was not collected."
              }
            }
          }
        }
      },
      "OnlyCanceledErrorResponse": {
        "title": "Only Canceled Subscriptions Error",
        "type": "object",
        "description": "Error response when attempting to reactivate a subscription that is not canceled.",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action being performed.",
            "example": "subscription.convert"
          },
          "result": {
            "type": "string",
            "description": "Result of the action.",
            "example": "error"
          },
          "error": {
            "type": "object",
            "description": "Details about the error encountered.",
            "properties": {
              "subscription.convert": {
                "type": "string",
                "description": "Error message indicating that only canceled subscriptions can be reactivated.",
                "example": "Only canceled subscriptions can be reactivated."
              }
            }
          }
        }
      },
      "OnlyDeactivatedErrorResponse": {
        "title": "Only Deactivated Subscriptions Error",
        "type": "object",
        "description": "Error response when attempting to reactivate a subscription that is not deactivated.",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action being performed.",
            "example": "subscription.convert"
          },
          "result": {
            "type": "string",
            "description": "Result of the action.",
            "example": "error"
          },
          "error": {
            "type": "object",
            "description": "Details about the error encountered.",
            "properties": {
              "subscription.convert": {
                "type": "string",
                "description": "Error message indicating that only deactivated subscriptions can be reactivated.",
                "example": "Only deactivated subscriptions can be reactivated."
              }
            }
          }
        }
      }
    }
  }
}
```