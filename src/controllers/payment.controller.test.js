import test from "node:test";
import assert from "node:assert/strict";
import {
  matchesPaymentIntent,
  matchesPaymentSession,
} from "./payment.controller.js";

const payment = {
  requestId: { toString: () => "request-123" },
  customerId: { toString: () => "customer-456" },
  amount: 15,
  currency: "BDT",
};

test("accepts a Checkout Session matching owner, request, amount, and currency", () => {
  assert.equal(
    matchesPaymentSession(
      {
        id: "cs_test_123",
        mode: "payment",
        metadata: { requestId: "request-123", customerId: "customer-456" },
        client_reference_id: "customer-456",
        amount_total: 1500,
        currency: "bdt",
      },
      payment,
    ),
    true,
  );
});

test("rejects a Checkout Session with a mismatched amount", () => {
  assert.equal(
    matchesPaymentSession(
      {
        id: "cs_test_123",
        mode: "payment",
        metadata: { requestId: "request-123", customerId: "customer-456" },
        client_reference_id: "customer-456",
        amount_total: 1501,
        currency: "bdt",
      },
      payment,
    ),
    false,
  );
});

test("rejects a Checkout Session with a mismatched owner or currency", () => {
  const session = {
    id: "cs_test_123",
    mode: "payment",
    metadata: { requestId: "request-123", customerId: "another-customer" },
    client_reference_id: "another-customer",
    amount_total: 1500,
    currency: "usd",
  };

  assert.equal(matchesPaymentSession(session, payment), false);
});

test("accepts only a succeeded Payment Intent with the expected amount and currency", () => {
  assert.equal(
    matchesPaymentIntent(
      {
        id: "pi_test_123",
        status: "succeeded",
        amount_received: 1500,
        currency: "bdt",
      },
      payment,
      "pi_test_123",
    ),
    true,
  );
  assert.equal(
    matchesPaymentIntent(
      {
        id: "pi_test_123",
        status: "succeeded",
        amount_received: 1501,
        currency: "bdt",
      },
      payment,
      "pi_test_123",
    ),
    false,
  );
  assert.equal(
    matchesPaymentIntent(
      {
        id: "pi_test_123",
        status: "processing",
        amount_received: 1500,
        currency: "bdt",
      },
      payment,
      "pi_test_123",
    ),
    false,
  );
});
