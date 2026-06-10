# Preview product tax

Preview estimated indirect taxes (VAT, GST, sales tax) for products before checkout.

Returns per-item details:
- `jurisdiction`, `taxType`, `taxRate`, `taxPercent`, `taxPrice`, and localized display amounts.

Send requests as one or more country/currency groups:
- U.S. groups: include `zip` at the **group level** to compute sales tax. If omitted, the response may return `taxRate: 0` and `taxPrice: 0`. ZIP is only supported at the group level.
- Pricing:
  - Virtual/non-catalog items: `pricing.price` is required.
  - Catalog items: if `pricing.price` (or `price`) is provided, it overrides the catalog price for the preview.


# OpenAPI definition

```json
{
  "openapi": "3.0.0",
  "info": {
    "description": "Sample",
    "version": "1.0",
    "title": "FastSpring API - Products",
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
      "name": "Products",
      "description": "Create, list, retrieve, preview, and delete products.\n"
    }
  ],
  "paths": {
    "/products/tax": {
      "post": {
        "summary": "Preview product tax",
        "tags": [
          "Products"
        ],
        "description": "Preview estimated indirect taxes (VAT, GST, sales tax) for products before checkout.\n\nReturns per-item details:\n- `jurisdiction`, `taxType`, `taxRate`, `taxPercent`, `taxPrice`, and localized display amounts.\n\nSend requests as one or more country/currency groups:\n- U.S. groups: include `zip` at the **group level** to compute sales tax. If omitted, the response may return `taxRate: 0` and `taxPrice: 0`. ZIP is only supported at the group level.\n- Pricing:\n  - Virtual/non-catalog items: `pricing.price` is required.\n  - Catalog items: if `pricing.price` (or `price`) is provided, it overrides the catalog price for the preview.\n",
        "operationId": "PreviewProductTax",
        "deprecated": false,
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/TaxRequest"
              },
              "examples": {
                "singleRegion_success": {
                  "summary": "Single region (virtual item with price)",
                  "value": {
                    "groups": [
                      {
                        "country": "US",
                        "currency": "USD",
                        "zip": "35006",
                        "items": [
                          {
                            "product": "virtual-coaching",
                            "pricing": {
                              "price": 299
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "mixedRegions_success": {
                  "summary": "Mixed regions (catalog and virtual items)",
                  "value": {
                    "groups": [
                      {
                        "country": "US",
                        "currency": "USD",
                        "zip": "35006",
                        "items": [
                          {
                            "product": "virtual-coaching",
                            "pricing": {
                              "price": 299
                            }
                          }
                        ]
                      },
                      {
                        "country": "AT",
                        "currency": "EUR",
                        "items": [
                          {
                            "product": "virtual-coaching",
                            "pricing": {
                              "price": 299
                            }
                          },
                          {
                            "product": "advanced-analytics-pro"
                          }
                        ]
                      }
                    ]
                  }
                },
                "singleRegion_error_missingPrice": {
                  "summary": "Single region (virtual item missing price)",
                  "value": {
                    "groups": [
                      {
                        "country": "US",
                        "currency": "USD",
                        "zip": "35006",
                        "items": [
                          {
                            "product": "virtual-coaching"
                          }
                        ]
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
                  "$ref": "#/components/schemas/TaxResponse"
                },
                "examples": {
                  "singleRegion_success": {
                    "summary": "Single region (virtual item with price)",
                    "value": {
                      "action": "product.tax.lookup",
                      "result": "success",
                      "page": 1,
                      "limit": 1,
                      "totalItems": 1,
                      "totalPages": 1,
                      "priceMode": "GROSS",
                      "results": [
                        {
                          "country": "US",
                          "currency": "USD",
                          "zip": "35006",
                          "totalGroupItems": 1,
                          "items": [
                            {
                              "productPath": "virtual-coaching",
                              "listPrice": 276.85,
                              "listPriceDisplay": "$276.85",
                              "tax": {
                                "jurisdiction": "US",
                                "taxCode": "DC020500",
                                "taxType": "US_SALES_TAX",
                                "taxRate": 0.08,
                                "taxPercent": 8,
                                "taxPrice": 22.15,
                                "taxPriceDisplay": "$22.15"
                              },
                              "productTotal": {
                                "total": 299,
                                "totalDisplay": "$299.00"
                              }
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "mixedRegions_success": {
                    "summary": "Mixed regions (catalog and virtual items)",
                    "value": {
                      "action": "product.tax.lookup",
                      "result": "success",
                      "page": 1,
                      "limit": 3,
                      "totalItems": 3,
                      "totalPages": 1,
                      "priceMode": "GROSS",
                      "results": [
                        {
                          "country": "US",
                          "currency": "USD",
                          "zip": "35006",
                          "totalGroupItems": 1,
                          "items": [
                            {
                              "productPath": "virtual-coaching",
                              "listPrice": 276.85,
                              "listPriceDisplay": "$276.85",
                              "tax": {
                                "jurisdiction": "US",
                                "taxCode": "DC020500",
                                "taxType": "US_SALES_TAX",
                                "taxRate": 0.08,
                                "taxPercent": 8,
                                "taxPrice": 22.15,
                                "taxPriceDisplay": "$22.15"
                              },
                              "productTotal": {
                                "total": 299,
                                "totalDisplay": "$299.00"
                              }
                            }
                          ]
                        },
                        {
                          "country": "AT",
                          "currency": "EUR",
                          "totalGroupItems": 2,
                          "items": [
                            {
                              "productPath": "virtual-coaching",
                              "listPrice": 249.17,
                              "listPriceDisplay": "€ 249,17",
                              "tax": {
                                "jurisdiction": "AT",
                                "taxCode": "DC020500",
                                "taxType": "VAT_TAX",
                                "taxRate": 0.2,
                                "taxPercent": 20,
                                "taxPrice": 49.83,
                                "taxPriceDisplay": "€ 49,83"
                              },
                              "productTotal": {
                                "total": 299,
                                "totalDisplay": "€ 299,00"
                              }
                            },
                            {
                              "productPath": "advanced-analytics-pro",
                              "listPrice": 1095,
                              "listPriceDisplay": "€ 1 095,00",
                              "tax": {
                                "jurisdiction": "AT",
                                "taxCode": "DC020500",
                                "taxType": "VAT_TAX",
                                "taxRate": 0.2,
                                "taxPercent": 20,
                                "taxPrice": 219,
                                "taxPriceDisplay": "€ 219,00"
                              },
                              "productTotal": {
                                "total": 1314,
                                "totalDisplay": "€ 1 314,00"
                              }
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "singleRegion_error_missingPrice": {
                    "summary": "Single region (virtual item missing price)",
                    "value": {
                      "action": "product.tax.lookup",
                      "result": "success",
                      "page": 1,
                      "limit": 1,
                      "totalItems": 1,
                      "totalPages": 1,
                      "priceMode": "GROSS",
                      "results": [
                        {
                          "country": "US",
                          "currency": "USD",
                          "zip": "35006",
                          "totalGroupItems": 1,
                          "items": [
                            {
                              "error": {
                                "message": "The virtual product price is invalid for path: virtual-coaching"
                              }
                            }
                          ]
                        }
                      ]
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Bad Request",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TaxErrorResponse400"
                },
                "examples": {
                  "missingCountry": {
                    "summary": "Missing country in group",
                    "value": {
                      "action": "product.tax.lookup",
                      "result": "error",
                      "error": {
                        "message": "The country request is invalid, index: 1"
                      }
                    }
                  },
                  "missingCurrency": {
                    "summary": "Missing currency in group",
                    "value": {
                      "action": "product.tax.lookup",
                      "result": "error",
                      "error": {
                        "message": "The currency request is invalid, index: 1"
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
      "TaxRequest": {
        "type": "object",
        "description": "Preview request for product taxes; supports optional pagination.",
        "required": [
          "groups"
        ],
        "properties": {
          "page": {
            "type": "integer",
            "minimum": 1,
            "description": "Page number for paginated results.",
            "example": 1
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "description": "Maximum number of items across all groups to include per page.",
            "example": 4
          },
          "groups": {
            "type": "array",
            "description": "One or more country/currency groups to evaluate in a single call.",
            "items": {
              "$ref": "#/components/schemas/TaxGroup"
            }
          }
        }
      },
      "TaxGroup": {
        "type": "object",
        "required": [
          "country",
          "currency",
          "items"
        ],
        "properties": {
          "country": {
            "type": "string",
            "description": "ISO 3166-1 alpha-2 country code.",
            "example": "US"
          },
          "currency": {
            "type": "string",
            "description": "ISO 4217 currency code for prices and taxes in this group.",
            "example": "USD"
          },
          "zip": {
            "type": "string",
            "description": "Optional group-level postal/ZIP code.",
            "example": "35006"
          },
          "items": {
            "type": "array",
            "minItems": 1,
            "items": {
              "$ref": "#/components/schemas/TaxGroupItem"
            }
          }
        }
      },
      "TaxGroupItem": {
        "type": "object",
        "required": [
          "product"
        ],
        "properties": {
          "product": {
            "type": "string",
            "description": "Product identifier (may be a catalog path or a virtual/non-catalog name).",
            "example": "virtual-coaching"
          },
          "pricing": {
            "type": "object",
            "description": "Pricing container for overrides and virtual/non-catalog items.",
            "properties": {
              "price": {
                "type": "number",
                "description": "Unit price in the group currency. Required for non-catalog products.",
                "example": 299
              }
            }
          }
        }
      },
      "TaxResponse": {
        "type": "object",
        "description": "Wrapper object for preview results with pagination and pricing mode metadata.",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action identifier for the operation.",
            "example": "product.tax.lookup"
          },
          "result": {
            "type": "string",
            "description": "Outcome of the operation.",
            "example": "success"
          },
          "page": {
            "type": "integer",
            "description": "Current page number.",
            "example": 1
          },
          "limit": {
            "type": "integer",
            "description": "Page size limit.",
            "example": 4
          },
          "totalItems": {
            "type": "integer",
            "description": "Total number of items across all result pages.",
            "example": 5
          },
          "totalPages": {
            "type": "integer",
            "description": "Total number of pages available.",
            "example": 2
          },
          "priceMode": {
            "type": "string",
            "description": "Pricing mode used when previewing totals.",
            "example": "GROSS"
          },
          "results": {
            "type": "array",
            "description": "Per-region results corresponding to request groups.",
            "items": {
              "$ref": "#/components/schemas/TaxResult"
            }
          }
        }
      },
      "TaxResult": {
        "type": "object",
        "description": "Preview output for a single region (country + currency).",
        "properties": {
          "country": {
            "type": "string",
            "description": "ISO 3166-1 alpha-2 country code for this result group.",
            "example": "US"
          },
          "currency": {
            "type": "string",
            "description": "ISO 4217 currency code used for amounts in this group.",
            "example": "USD"
          },
          "zip": {
            "type": "string",
            "description": "Group-level postal/ZIP code (if provided in the request).",
            "example": "35006"
          },
          "totalGroupItems": {
            "type": "integer",
            "description": "Number of items evaluated in this group (pre-pagination).",
            "example": 2
          },
          "items": {
            "type": "array",
            "description": "One entry per requested item (aligned to the input order within the group).",
            "items": {
              "oneOf": [
                {
                  "title": "Success item",
                  "description": "Returned when the item can be evaluated.",
                  "allOf": [
                    {
                      "$ref": "#/components/schemas/TaxResultItemSuccess"
                    }
                  ]
                },
                {
                  "title": "Error item",
                  "description": "Returned when the item cannot be evaluated.",
                  "allOf": [
                    {
                      "$ref": "#/components/schemas/TaxResultItemError"
                    }
                  ]
                }
              ]
            }
          }
        }
      },
      "TaxResultItemSuccess": {
        "type": "object",
        "description": "Successful per-item preview result.",
        "properties": {
          "productPath": {
            "type": "string",
            "description": "Product identifier/path provided in the request.",
            "example": "virtual-coaching"
          },
          "listPrice": {
            "type": "number",
            "description": "Item price excluding tax when priceMode is GROSS (or base price used to compute tax).",
            "example": 276.85
          },
          "listPriceDisplay": {
            "type": "string",
            "description": "Localized display string for the list price.",
            "example": "$276.85"
          },
          "tax": {
            "$ref": "#/components/schemas/TaxDetail"
          },
          "productTotal": {
            "$ref": "#/components/schemas/ProductTotal"
          }
        }
      },
      "TaxResultItemError": {
        "type": "object",
        "description": "Error result for an item that could not be evaluated.",
        "properties": {
          "error": {
            "type": "object",
            "description": "Error payload when previewing the item failed.",
            "properties": {
              "message": {
                "type": "string",
                "description": "Human-readable error message.",
                "example": "The virtual product price is invalid for path: virtual-coaching"
              }
            }
          }
        }
      },
      "TaxDetail": {
        "type": "object",
        "description": "Applied tax details for the item.",
        "properties": {
          "jurisdiction": {
            "type": "string",
            "description": "Jurisdiction used to determine the rate (e.g., country or state).",
            "example": "US"
          },
          "taxCode": {
            "type": "string",
            "description": "Tax category code used when calculating the rule.",
            "example": "DC020500"
          },
          "taxType": {
            "type": "string",
            "description": "Type of tax applied.",
            "example": "US_SALES_TAX"
          },
          "taxRate": {
            "type": "number",
            "minimum": 0,
            "maximum": 1,
            "description": "Decimal tax rate applied.",
            "example": 0.08
          },
          "taxPercent": {
            "type": "number",
            "minimum": 0,
            "maximum": 100,
            "description": "Percentage tax rate applied.",
            "example": 8
          },
          "taxPrice": {
            "type": "number",
            "minimum": 0,
            "description": "Calculated tax amount.",
            "example": 22.15
          },
          "taxPriceDisplay": {
            "type": "string",
            "description": "Localized display string for the tax amount.",
            "example": "$22.15"
          }
        }
      },
      "ProductTotal": {
        "type": "object",
        "description": "Item total including applicable taxes in the group currency.",
        "properties": {
          "total": {
            "type": "number",
            "description": "Total amount for the item.",
            "example": 299
          },
          "totalDisplay": {
            "type": "string",
            "description": "Localized display string for the item total.",
            "example": "$299.00"
          }
        }
      },
      "TaxErrorResponse400": {
        "type": "object",
        "description": "Error payload returned when the request body is invalid (e.g., missing required group fields).",
        "properties": {
          "action": {
            "type": "string",
            "description": "Action identifier for the operation.",
            "example": "product.tax.lookup"
          },
          "result": {
            "type": "string",
            "description": "Outcome of the operation.",
            "example": "error"
          },
          "error": {
            "type": "object",
            "description": "Error details.",
            "properties": {
              "message": {
                "type": "string",
                "description": "Human-readable message describing the validation error. The message may include an index indicating which group failed validation.",
                "example": "The country request is invalid, index: 1"
              }
            }
          }
        }
      }
    }
  }
}
```