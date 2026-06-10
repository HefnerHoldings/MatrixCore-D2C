import { describe, it, expect, vi } from "vitest";
import { registerAdminWaasRoutes } from "../admin-waas";

// Mock auth middleware
vi.mock("../../auth", () => ({
  requireAdmin: (req: any, res: any, next: any) => {
    req.session = { orgId: "org_test" };
    next();
  }
}));

// Mock DB
vi.mock("@db", () => ({
  db: {
    insert: (table: any) => ({
      values: (vals: any) => ({
        returning: () => Promise.resolve([{ id: "mock_id", planCode: vals.planCode, priceMilli: vals.priceMilli }]),
        execute: () => Promise.resolve()
      })
    })
  }
}));

describe("Admin WaaS Routes", () => {
  it("should block empty domain or prompt", async () => {
    let statusCode = 0;
    let responseBody: any = null;
    
    const req = { body: { domain: "", prompt: "test" }, session: { orgId: "org_test" } } as any;
    const res = {
      status: (code: number) => { statusCode = code; return res; },
      json: (body: any) => { responseBody = body; return res; }
    } as any;

    const app = {
      use: vi.fn(),
      post: vi.fn((path, middleware, handler) => {
        if (path === "/build") {
           // Simulate calling the handler
           handler(req, res);
        }
      })
    } as any;

    const expressMock = {
       Router: () => app
    };
    
    vi.mock("express", () => ({ Router: expressMock.Router }));
    
    // Create new router
    registerAdminWaasRoutes({ use: (path: string, router: any) => {
        // Trigger the registered POST manually
        const postFn = router.post.mock.calls[0][2];
        postFn(req, res);
    } } as any);

    expect(statusCode).toBe(400);
    expect(responseBody.error).toBe("Domene og prompt er påkrevd.");
  });

  it("should create WaaS tenant successfully", async () => {
    let statusCode = 0;
    let responseBody: any = null;
    
    const req = { body: { domain: "test.com", prompt: "A cool store", tier: "pro", hubs: ["logistics", "finance"] }, session: { orgId: "org_test" } } as any;
    const res = {
      status: (code: number) => { statusCode = code; return res; },
      json: (body: any) => { responseBody = body; return res; }
    } as any;

    const app = {
      use: vi.fn(),
      post: vi.fn()
    } as any;

    const expressMock = {
       Router: () => app
    };
    
    vi.mock("express", () => ({ Router: expressMock.Router }));
    
    // Create new router
    registerAdminWaasRoutes({ use: (path: string, router: any) => {
        // Trigger the registered POST manually
        const postFn = router.post.mock.calls[0][2];
        // Note: it is async
        postFn(req, res).then(() => {
          expect(responseBody.success).toBe(true);
          expect(responseBody.message).toContain("WaaS generering startet!");
        });
    } } as any);
  });
});
