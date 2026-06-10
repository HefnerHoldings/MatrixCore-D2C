# Update a subscription

Updates active subscriptions, including product changes, discounts, add-ons, renewal settings, and more.

<details>
  <summary><b>🔍 How to use the "Try It" feature</b></summary>
  <div id="how-to-use-try-it" style={{ margin: "30px 10px" }}>
    <table>
      <thead>
        <tr>
          <th>Step</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>1. Provide basic auth credentials</strong></td>
          <td>
            <ul>
              <li>Locate the <strong>CREDENTIALS</strong> section to the right.</li>
              <li>Enter your <strong>username</strong> and <strong>password</strong> for basic authentication.</li>
              <li>Ensure the credentials are correctly input to authenticate your requests.</li>
            </ul>
          </td>
        </tr>
        <tr>
          <td><strong>2. Choose a request example</strong></td>
          <td>
            <ul>
              <li>If multiple request examples exist, select one from the <strong>EXAMPLES</strong> drop-down menu.</li>
              <li>The request body updates automatically based on your selection.</li>
            </ul>
          </td>
        </tr>
        <tr>
          <td><strong>3. Edit parameters</strong></td>
          <td>
            <ul>
              <li>
                <p>
                  Edit the JSON fields listed under the <strong>BODY PARAMS</strong> section. When you add a new value, the example value will be overridden. Your changes update the request preview instantly.
                </p>

```
            <Image
              align="center"
              className="border"
              border={true}
              src="https://files.readme.io/95a92216fe4a2d12708e992ad1d1bc6a9c3e25ed798e54e9eb2ac1c997a20b9c-Screenshot_2025-01-29_at_3.49.25_PM.png"
            />
          </li>
        </ul>
      </td>
    </tr>
    <tr>
      <td><strong>4. Send the request</strong></td>
      <td>
        <ul>
          <li>Click <strong>Try It!</strong> to submit the request and view the response body below.</li>
        </ul>
      </td>
    </tr>
  </tbody>
</table>
```

  </div>
</details>

<details>
  <summary><b>📘 Request body examples and use cases</b></summary>
  <div id="request-body-examples" style={{ margin: "30px 10px" }}>
    <h3>Select a request body example</h3>

```
<p>
  All of the request body examples listed below can be selected from the <strong>EXAMPLES</strong> drop-down menu in the top-right corner of the <strong>Try It!</strong> feature.
</p>

<Image
  align="center"
  className="border"
  border={true}
  src="https://files.readme.io/cf09bebcdfcb05f20a3e06592e3964056554874efaf3ce9295ab35d0dc6e5b79-Screenshot_2025-01-29_at_4.33.58_PM.png"
/>

<br />
<br />

<table border="1" cellSpacing="0" cellPadding="8">
  <thead>
    <tr>
      <th><b>Request Body Example</b></th>
      <th><b>Use Case</b></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Modify Product for Subscription</b></td>
      <td>Update the primary product, change the quantity, or apply/remove a coupon for an active subscription.</td>
    </tr>
    <tr>
      <td><b>Modify Next Charge Date</b></td>
      <td>Change the next charge date or end date of a subscription, and modify the product, quantity, or apply/remove a coupon (proration is not supported).</td>
    </tr>
    <tr>
      <td><b>Modify Price or Apply Discount</b></td>
      <td>Adjust the price of an active subscription without changing the product.</td>
    </tr>
    <tr>
      <td><b>Discount with Amount Off</b></td>
      <td>Apply a fixed amount discount to a subscription for a set duration.</td>
    </tr>
    <tr>
      <td><b>Discount with Percent Off</b></td>
      <td>Apply a percentage-based discount to a subscription for a specific number of billing periods or indefinitely.</td>
    </tr>
    <tr>
      <td><b>Preview Proration</b></td>
      <td>Preview prorated charges and credits before making actual changes to a subscription, aiding in estimating price changes due to upgrades or downgrades.</td>
    </tr>
    <tr>
      <td><b>Add or Edit Subscription Add-on</b></td>
      <td>Add a new subscription add-on or modify the quantity and pricing of an existing add-on.</td>
    </tr>
    <tr>
      <td><b>Remove a Subscription Add-on</b></td>
      <td>Remove an add-on from a subscription by setting its quantity to 0.</td>
    </tr>
    <tr>
      <td><b>Resume a Canceled Subscription</b></td>
      <td>Reactivate a subscription that was canceled but has not yet been deactivated.</td>
    </tr>
    <tr>
      <td><b>Switch to Manual Renewal</b></td>
      <td>Switch a subscription from automatic renewal to manual renewal, requiring the buyer to manually pay each period.</td>
    </tr>
    <tr>
      <td><b>Set End Date and Remaining Periods</b></td>
      <td>Set a fixed end date or define the number of remaining billing periods before a subscription stops renewing.</td>
    </tr>
    <tr>
      <td><b>Renew Subscription Indefinitely</b></td>
      <td>Remove an existing end date or remaining periods so the subscription renews indefinitely.</td>
    </tr>
    <tr>
      <td><b>Add or Update Tax Exemption ID</b></td>
      <td>Add or update a tax exemption ID for a subscription to apply tax exemption rules.</td>
    </tr>
    <tr>
      <td><b>Remove Tax Exemption ID</b></td>
      <td>Remove an existing tax exemption ID from a subscription by providing an empty string as the value.</td>
    </tr>
  </tbody>
</table>

<br />
```

  </div>
</details>

<div style={{ margin: "20px" }} />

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
    "/subscriptions": {
      "post": {
        "summary": "Update a subscription",
        "description": "Updates active subscriptions, including product changes, discounts, add-ons, renewal settings, and more.",
        "tags": [
          "Subscriptions"
        ],
        "operationId": "updateSubscription",
        "requestBody": {
          "description": "Request body containing subscription updates.",
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "subscriptions": {
                    "type": "array",
                    "description": "List of subscription changes to apply.",
                    "items": {
                      "type": "object",
                      "required": [
                        "subscription",
                        "product",
                        "quantity"
                      ],
                      "properties": {
                        "subscription": {
                          "type": "string",
                          "description": "Unique identifier for the subscription.",
                          "example": "aBCDE12fGH3iJkL4mNOpqr"
                        },
                        "product": {
                          "type": "string",
                          "description": "Catalog product path of the new subscription product.",
                          "example": "new-monthly-subscription"
                        },
                        "quantity": {
                          "type": "integer",
                          "description": "Quantity of the product or add-on.",
                          "example": 1
                        },
                        "next": {
                          "type": "string",
                          "format": "date-time",
                          "description": "The next charge date for the subscription (UTC format or epoch time in milliseconds).",
                          "example": "2025-12-31"
                        },
                        "end": {
                          "type": "string",
                          "format": "date",
                          "description": "The end date for the subscription (YYYY-MM-DD format) or 0 for indefinite renewal.",
                          "example": "2025-12-31"
                        },
                        "isEndDateSet": {
                          "type": "boolean",
                          "description": "Indicates whether the end date is explicitly set.",
                          "example": true
                        },
                        "coupons": {
                          "type": "array",
                          "description": "Array of coupon codes applied to the subscription. Pass an empty array to remove coupons.",
                          "items": {
                            "type": "string"
                          },
                          "example": [
                            "coupon_code"
                          ]
                        },
                        "addons": {
                          "type": "array",
                          "description": "List of add-on products to add, update, or remove for the subscription.",
                          "items": {
                            "type": "object",
                            "properties": {
                              "product": {
                                "type": "string",
                                "description": "Add-on product path.",
                                "example": "add-on-product-path"
                              },
                              "quantity": {
                                "type": "integer",
                                "description": "Quantity of the add-on product. Set to 0 to remove the add-on.",
                                "example": 0
                              },
                              "pricing": {
                                "type": "object",
                                "description": "Pricing details for the add-on.",
                                "properties": {
                                  "price": {
                                    "type": "object",
                                    "description": "Price for the add-on in various currencies.",
                                    "properties": {
                                      "USD": {
                                        "type": "number",
                                        "description": "Price in USD.",
                                        "example": 5
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        },
                        "pricing": {
                          "type": "object",
                          "description": "Pricing and discount details for the subscription.",
                          "properties": {
                            "price": {
                              "type": "object",
                              "description": "Base price for the subscription in various currencies.",
                              "properties": {
                                "USD": {
                                  "type": "number",
                                  "description": "Price in USD.",
                                  "example": 10
                                }
                              }
                            },
                            "discount": {
                              "type": "object",
                              "description": "Discount applied to the subscription.",
                              "properties": {
                                "type": {
                                  "type": "string",
                                  "description": "Type of discount (amount or percent).",
                                  "enum": [
                                    "amount",
                                    "percent"
                                  ],
                                  "example": "amount"
                                },
                                "amount": {
                                  "type": "number",
                                  "description": "Fixed discount amount.",
                                  "example": 3.5
                                },
                                "percentage": {
                                  "type": "number",
                                  "description": "Percentage discount.",
                                  "example": 5
                                },
                                "duration": {
                                  "type": "string",
                                  "description": "Duration of the discount (number of billing periods or \"all\" for indefinite).",
                                  "example": "all"
                                }
                              }
                            }
                          }
                        },
                        "manualRenew": {
                          "type": "boolean",
                          "description": "If true, changes the subscription to manual renewal.",
                          "example": true
                        },
                        "taxExemptId": {
                          "type": "string",
                          "description": "Tax exemption ID to add or update for the subscription.",
                          "example": "tax-exempt-id"
                        },
                        "deactivation": {
                          "type": "object",
                          "nullable": true,
                          "description": "Set to null to resume a canceled subscription.",
                          "example": null
                        },
                        "prorate": {
                          "type": "boolean",
                          "description": "If true, calculates prorated charges or credits based on changes made. Any refunds are applied as a credit to the remaining period.\n\nThe `prorate` parameter is not supported when updating the next charge date.\n",
                          "example": true
                        },
                        "preview": {
                          "type": "boolean",
                          "description": "If true, returns a preview of prorated charges and credits without committing the changes.",
                          "example": true
                        },
                        "remainingPeriods": {
                          "type": "integer",
                          "nullable": true,
                          "description": "Number of remaining billing periods for the subscription. Set to null for indefinite renewal.",
                          "example": 4
                        }
                      }
                    }
                  }
                },
                "required": [
                  "subscriptions"
                ]
              },
              "examples": {
                "ModifyProduct": {
                  "summary": "Modify Product for Subscription",
                  "description": "Update the primary product, quantity, and optionally apply or remove a coupon for an active subscription.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "product": "new-monthly-subscription",
                        "quantity": 1,
                        "coupons": [
                          "coupon_code"
                        ],
                        "prorate": true
                      }
                    ]
                  }
                },
                "ModifyNextChargeDate": {
                  "summary": "Modify Next Charge Date",
                  "description": "Update the next charge date and end date for a subscription. Includes options to modify product, quantity, and apply or remove a coupon. The `prorate` parameter is not supported when updating the next charge date.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "next": 1712188800000,
                        "end": "2025-12-31",
                        "product": "subscription-product-1",
                        "quantity": 1,
                        "coupons": [
                          "valid_coupon_code"
                        ],
                        "prorate": false
                      }
                    ]
                  }
                },
                "ModifyPriceOrDiscount": {
                  "summary": "Modify Price or Apply Discount",
                  "description": "Adjust the price of an active subscription without changing the product.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "pricing": {
                          "price": {
                            "USD": 10
                          }
                        }
                      }
                    ]
                  }
                },
                "DiscountWithAmountOff": {
                  "summary": "Discount with Amount Off",
                  "description": "Apply a discount of a specific amount to a subscription for a defined duration.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "pricing": {
                          "price": {
                            "USD": 10
                          },
                          "discount": {
                            "type": "amount",
                            "amount": 3.5,
                            "duration": "all"
                          }
                        }
                      }
                    ]
                  }
                },
                "DiscountWithPercentOff": {
                  "summary": "Discount with Percent Off",
                  "description": "Apply a percentage discount to a subscription for a specific number of periods or indefinitely.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "pricing": {
                          "price": 9.95,
                          "discount": {
                            "type": "percent",
                            "percentage": 5,
                            "duration": 2
                          }
                        }
                      }
                    ]
                  }
                },
                "PreviewProration": {
                  "summary": "Preview Proration",
                  "description": "Request a preview of prorated charges and credits for a subscription eligible for proration. This preview calculates the charges and credits resulting from the subscription changes without committing the changes. \n\nWhen the preview CAag is set to `true` along with the `prorate` CAag, the endpoint returns a detailed estimate of applicable charges, credits, and refunds for eligible plan modifications.\n\nProration considers the remaining balance on the subscription:\n  - For **upgrades**, the remaining balance is deducted from new charges.\n  - For **downgrades**, excess charges are refunded or credited to the buyer.\n",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "subscription-id",
                        "prorate": true,
                        "preview": true
                      }
                    ]
                  }
                },
                "AddOrEditAddon": {
                  "summary": "Add or Edit Subscription Add-on",
                  "description": "Add a new subscription add-on or update the quantity and pricing of an existing add-on.\n\nA subscription add-on product path is a standalone catalog item linked to a subscription. Add-ons renew with the subscription, and their price is treated as periodic, not one-time.\n",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "addons": [
                          {
                            "product": "add-on-product-path",
                            "quantity": 20,
                            "pricing": {
                              "price": {
                                "USD": 5
                              }
                            }
                          }
                        ],
                        "prorate": true
                      }
                    ]
                  }
                },
                "RemoveAddon": {
                  "summary": "Remove a Subscription Add-on",
                  "description": "Remove an existing add-on from a subscription by setting its quantity to 0.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "addons": [
                          {
                            "product": "existing-add-on-product-being-removed",
                            "quantity": 0
                          }
                        ],
                        "prorate": false
                      }
                    ]
                  }
                },
                "ResumeCanceledSubscription": {
                  "summary": "Resume a Canceled Subscription",
                  "description": "Resume a subscription that has been canceled but not yet deactivated.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "deactivation": null
                      }
                    ]
                  }
                },
                "SwitchToManualRenew": {
                  "summary": "Switch to Manual Renewal",
                  "description": "Change a subscription from automatic renewal to manual renewal, where payment details are not stored on file because the buyer is required to pay for each period manually.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "manualRenew": true
                      }
                    ]
                  }
                },
                "SetEndDateAndRemainingPeriods": {
                  "summary": "Set End Date and Remaining Periods",
                  "description": "Adjust a subscription's end date or define the number of remaining billing periods. This ensures the subscription stops renewing beyond the specified point.\n\nThe `end` date takes precedence if both an `end` date and `remainingPeriods` are provided.\n",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "end": "2025-12-31",
                        "isEndDateSet": true,
                        "remainingPeriods": 4
                      }
                    ]
                  }
                },
                "RenewIndefinitely": {
                  "summary": "Renew Subscription Indefinitely",
                  "description": "Reverse any previously set end dates or remaining periods to allow the subscription to renew indefinitely.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "remainingPeriods": null
                      }
                    ]
                  }
                },
                "AddOrUpdateTaxExemptionId": {
                  "summary": "Add or Update Tax Exemption ID",
                  "description": "Add or update the tax exemption ID for an active subscription to apply appropriate tax exemption rules.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "taxExemptId": "tax-exempt-id"
                      }
                    ]
                  }
                },
                "RemoveTaxExemptionId": {
                  "summary": "Remove Tax Exemption ID",
                  "description": "Remove the tax exemption ID from an active subscription by providing an empty string as the value.",
                  "value": {
                    "subscriptions": [
                      {
                        "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                        "taxExemptId": ""
                      }
                    ]
                  }
                }
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "OK",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UpdateSubscriptionResponse"
                },
                "examples": {
                  "ChangeProductResponse": {
                    "summary": "Change Product Response",
                    "description": "Response when the product for an active subscription is successfully updated.",
                    "value": {
                      "subscriptions": [
                        {
                          "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                          "action": "subscription.update",
                          "result": "success"
                        }
                      ]
                    }
                  },
                  "PreviewChargeResponse": {
                    "summary": "Preview Charge Response",
                    "description": "Response when a preview of prorated charges is requested.",
                    "value": {
                      "subscriptions": [
                        {
                          "subscription": "aBCDE12fGH3iJkL4mNOpqr",
                          "action": "subscription.update",
                          "result": "success",
                          "prorated": true,
                          "proration": {
                            "productPath": "add-on-subscription",
                            "currency": "USD",
                            "nextPeriodStartDate": "2025-11-01T00:00:00.000Z",
                            "nextPeriodEndDate": "2025-11-30T00:00:00.000Z",
                            "previousRemainingDays": 29,
                            "periodPastDays": 1,
                            "nextRemainingDays": 29,
                            "regularPeriod": {
                              "unit": "MONTH",
                              "unitCount": 1
                            },
                            "nextPricePerPeriod": {
                              "amount": 410,
                              "period": {
                                "count": 1,
                                "unit": "month"
                              }
                            },
                            "previousPricePerPeriod": {
                              "amount": 205,
                              "period": {
                                "count": 1,
                                "unit": "month"
                              }
                            },
                            "utilizedAmount": 6.83,
                            "creditAmount": 198.17,
                            "proratedAmount": 396.34,
                            "chargeAmount": 198.17
                          }
                        }
                      ]
                    }
                  },
                  "PreviewRefundCreditResponse": {
                    "summary": "Preview Refund/Credit Response",
                    "description": "Response when a preview of prorated refunds or credits is requested.",
                    "value": {
                      "subscriptions": [
                        {
                          "subscription": "athBG1DPTFuOcw0iwPwi4A",
                          "action": "subscription.update",
                          "result": "success",
                          "prorated": true,
                          "proration": {
                            "productPath": "japan-sub",
                            "currency": "USD",
                            "nextPeriodStartDate": "2025-11-03T00:00:00.000Z",
                            "nextPeriodEndDate": "2025-11-09T00:00:00.000Z",
                            "previousRemainingDays": 30,
                            "periodPastDays": 0,
                            "nextRemainingDays": 7,
                            "regularPeriod": {
                              "unit": "WEEK",
                              "unitCount": 1
                            },
                            "nextPricePerPeriod": {
                              "amount": 10,
                              "period": {
                                "count": 1,
                                "unit": "week"
                              }
                            },
                            "previousPricePerPeriod": {
                              "amount": 100,
                              "period": {
                                "count": 1,
                                "unit": "month"
                              }
                            },
                            "utilizedAmount": 0,
                            "prorateAdjustment": 100,
                            "proratedAmount": 10,
                            "refundAmount": 90
                          }
                        }
                      ]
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
      "UpdateSubscriptionResponse": {
        "title": "Update Subscription Response",
        "description": "Comprehensive schema for the response returned by the \"Update a Subscription\" endpoint.",
        "type": "object",
        "properties": {
          "subscriptions": {
            "type": "array",
            "description": "List of subscription updates.",
            "items": {
              "type": "object",
              "properties": {
                "subscription": {
                  "type": "string",
                  "description": "The unique identifier of the subscription.",
                  "example": "aBCDE12fGH3iJkL4mNOpqr"
                },
                "action": {
                  "type": "string",
                  "description": "The action performed on the subscription.",
                  "example": "subscription.update"
                },
                "result": {
                  "type": "string",
                  "description": "The result of the action (e.g., success or error).",
                  "example": "success"
                },
                "prorated": {
                  "type": "boolean",
                  "description": "Indicates whether proration was applied to the subscription update.",
                  "example": true
                },
                "proration": {
                  "type": "object",
                  "description": "Details of proration calculations, if applicable.",
                  "properties": {
                    "productPath": {
                      "type": "string",
                      "description": "The product path for the subscription item.",
                      "example": "add-on-subscription"
                    },
                    "currency": {
                      "type": "string",
                      "description": "The currency used for the proration calculations.",
                      "example": "USD"
                    },
                    "nextPeriodStartDate": {
                      "type": "string",
                      "format": "date-time",
                      "description": "The start date of the next billing period.",
                      "example": "2025-11-01T00:00:00.000Z"
                    },
                    "nextPeriodEndDate": {
                      "type": "string",
                      "format": "date-time",
                      "description": "The end date of the next billing period.",
                      "example": "2025-11-30T00:00:00.000Z"
                    },
                    "previousRemainingDays": {
                      "type": "number",
                      "description": "The remaining days in the previous billing period before the change.",
                      "example": 29
                    },
                    "periodPastDays": {
                      "type": "number",
                      "description": "The days elapsed in the current billing period.",
                      "example": 1
                    },
                    "nextRemainingDays": {
                      "type": "number",
                      "description": "The remaining days in the new billing period after the change.",
                      "example": 29
                    },
                    "regularPeriod": {
                      "type": "object",
                      "description": "Details about the regular billing period.",
                      "properties": {
                        "unit": {
                          "type": "string",
                          "description": "Time unit for the billing period.",
                          "example": "MONTH"
                        },
                        "unitCount": {
                          "type": "integer",
                          "description": "Number of units in the billing period.",
                          "example": 1
                        }
                      }
                    },
                    "nextPricePerPeriod": {
                      "type": "object",
                      "description": "Pricing details for the next billing period.",
                      "properties": {
                        "amount": {
                          "type": "number",
                          "description": "The price amount for the next period.",
                          "example": 410
                        },
                        "period": {
                          "type": "object",
                          "description": "The period details for the price.",
                          "properties": {
                            "count": {
                              "type": "integer",
                              "description": "The number of periods.",
                              "example": 1
                            },
                            "unit": {
                              "type": "string",
                              "description": "The unit of time for the period.",
                              "example": "month"
                            }
                          }
                        }
                      }
                    },
                    "previousPricePerPeriod": {
                      "type": "object",
                      "description": "Pricing details for the previous billing period.",
                      "properties": {
                        "amount": {
                          "type": "number",
                          "description": "The price amount for the previous period.",
                          "example": 205
                        },
                        "period": {
                          "type": "object",
                          "description": "The period details for the price.",
                          "properties": {
                            "count": {
                              "type": "integer",
                              "description": "The number of periods.",
                              "example": 1
                            },
                            "unit": {
                              "type": "string",
                              "description": "The unit of time for the period.",
                              "example": "month"
                            }
                          }
                        }
                      }
                    },
                    "utilizedAmount": {
                      "type": "number",
                      "description": "The prorated amount for the used portion of the subscription.",
                      "example": 6.83
                    },
                    "creditAmount": {
                      "type": "number",
                      "description": "The credit amount applied for unused portions.",
                      "example": 198.17
                    },
                    "proratedAmount": {
                      "type": "number",
                      "description": "The prorated price for the new item.",
                      "example": 396.34
                    },
                    "chargeAmount": {
                      "type": "number",
                      "description": "The charge applied after proration.",
                      "example": 198.17
                    },
                    "prorateAdjustment": {
                      "type": "number",
                      "description": "The prorated price for the unused portion of the subscription.",
                      "example": 100
                    },
                    "refundAmount": {
                      "type": "number",
                      "description": "The refunded amount for unused portions.",
                      "example": 90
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