import crypto from "crypto";
import mongoose from "mongoose";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import { getStripe } from "../config/stripe.js";
import { createNotification } from "../utils/notifications.js";

function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

export function matchesPaymentSession(session, payment) {
  return (
    session.mode === "payment" &&
    session.metadata?.requestId === payment.requestId.toString() &&
    session.metadata?.customerId === payment.customerId.toString() &&
    session.client_reference_id === payment.customerId.toString() &&
    session.amount_total === Math.round(Number(payment.amount) * 100) &&
    session.currency?.toLowerCase() === payment.currency.toLowerCase()
  );
}

function getPaymentIntentId(session) {
  return typeof session.payment_intent === "string" ?
      session.payment_intent
    : session.payment_intent?.id || "";
}

export function matchesPaymentIntent(paymentIntent, payment, expectedId) {
  return (
    Boolean(expectedId) &&
    paymentIntent?.id === expectedId &&
    paymentIntent.status === "succeeded" &&
    paymentIntent.amount_received === Math.round(Number(payment.amount) * 100) &&
    paymentIntent.currency?.toLowerCase() === payment.currency.toLowerCase()
  );
}

async function markVerifiedPayment(session) {
  if (session.payment_status !== "paid") return false;

  const payment = await Payment.findOne({ transactionId: session.id });
  if (!payment || !matchesPaymentSession(session, payment)) {
    console.error(
      `Ignoring unrecognized or mismatched paid Stripe session ${session.id}`,
    );
    return false;
  }

  const paymentIntentId = getPaymentIntentId(session);
  if (!paymentIntentId) {
    console.error(`Paid Stripe session ${session.id} has no payment intent`);
    return false;
  }
  const paymentIntent =
    await getStripe().paymentIntents.retrieve(paymentIntentId);
  if (!matchesPaymentIntent(paymentIntent, payment, paymentIntentId)) {
    console.error(
      `Ignoring paid Stripe session ${session.id} with an unverified payment intent`,
    );
    return false;
  }

  const requestFilter = {
    _id: payment.requestId,
    customerId: payment.customerId,
    status: "AWAITING_PAYMENT",
    paymentStatus: { $in: ["UNPAID", "PENDING", "FAILED"] },
    finalFee: payment.amount,
    $or: [
      { paymentSessionId: session.id },
      { paymentSessionId: "" },
      { paymentSessionId: { $exists: false } },
    ],
  };
  const paidAt = new Date();

  if (payment.status === "PAID") {
    await Payment.updateOne(
      { _id: payment._id, status: "PAID" },
      { $set: { paymentIntentId } },
    );
    const requestUpdate = await CollectionRequest.updateOne(requestFilter, {
      $set: {
        status: "PAID",
        paymentStatus: "PAID",
        paidTransactionId: session.id,
        updatedAt: paidAt,
      },
    });
    if (requestUpdate.modifiedCount > 0) return true;

    const request = await CollectionRequest.findById(payment.requestId)
      .select("status paidTransactionId")
      .lean();
    return (
      request?.status === "PAID" &&
      (!request.paidTransactionId || request.paidTransactionId === session.id)
    );
  }
  if (!["PENDING", "FAILED"].includes(payment.status)) {
    return false;
  }

  const requestUpdate = await CollectionRequest.updateOne(requestFilter, {
    $set: {
      status: "PAID",
      paymentStatus: "PAID",
      paidTransactionId: session.id,
      updatedAt: paidAt,
    },
  });
  if (requestUpdate.modifiedCount === 0) {
    const request = await CollectionRequest.findById(payment.requestId)
      .select("status paidTransactionId")
      .lean();
    if (
      request?.status !== "PAID" ||
      request.paidTransactionId !== session.id
    ) {
      console.error(
        `Ignoring paid Stripe session ${session.id} because its request is no longer payable`,
      );
      return false;
    }
  }

  const paymentUpdate = await Payment.updateOne(
    { _id: payment._id, status: { $in: ["PENDING", "FAILED"] } },
    {
      $set: {
        status: "PAID",
        paymentIntentId,
        paidAt,
        method: session.payment_method_types?.[0] || "Stripe",
        gatewayResponse: session,
        updatedAt: paidAt,
      },
    },
  );

  if (paymentUpdate.modifiedCount > 0) {
    await createNotification({
      userId: payment.customerId,
      title: "Payment completed",
      message: "Your collection payment was verified",
      type: "payment",
      link: `/dashboard/requests/${payment.requestId}`,
    });
    return true;
  }

  const latestPayment = await Payment.findById(payment._id)
    .select("status")
    .lean();
  return latestPayment?.status === "PAID";
}

async function markFailedPayment(session) {
  const payment = await Payment.findOne({ transactionId: session.id });
  if (!payment) return;

  if (!matchesPaymentSession(session, payment)) {
    console.error(
      `Ignoring unrecognized or mismatched failed Stripe session ${session.id}`,
    );
    return;
  }

  const failedAt = new Date();
  const paymentIntentId = getPaymentIntentId(session);
  const failedPaymentUpdate = {
    status: "FAILED",
    gatewayResponse: session,
    updatedAt: failedAt,
  };
  if (paymentIntentId) failedPaymentUpdate.paymentIntentId = paymentIntentId;
  const paymentUpdate = await Payment.updateOne(
    { _id: payment._id, status: "PENDING" },
    { $set: failedPaymentUpdate },
  );
  if (paymentUpdate.modifiedCount === 0) return;

  await CollectionRequest.updateOne(
    {
      _id: payment.requestId,
      customerId: payment.customerId,
      status: "AWAITING_PAYMENT",
      paymentStatus: "PENDING",
      paymentSessionId: session.id,
    },
    { $set: { paymentStatus: "FAILED", updatedAt: failedAt } },
  );
}

async function getReusablePendingSession(stripe, requestId) {
  const existing = await Payment.findOne({
    requestId,
    status: "PENDING",
  })
    .sort({ createdAt: -1 })
    .lean();
  if (!existing) return null;

  const session = await stripe.checkout.sessions.retrieve(
    existing.transactionId,
  );
  if (session.payment_status === "paid") {
    const verified = await markVerifiedPayment(session);
    return verified ? { paid: true } : { invalid: true };
  }

  if (
    (session.status === "open" && session.payment_status === "unpaid") ||
    (session.status === "complete" && session.payment_status === "unpaid")
  ) {
    return {
      pending: true,
      url: existing.sessionUrl || session.url || "",
    };
  }

  await markFailedPayment(session);
  return null;
}

export async function createCheckoutSession(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.body.requestId)) {
      return fail(res, 400, "Invalid request ID");
    }

    const request = await CollectionRequest.findOne({
      _id: req.body.requestId,
      customerId: req.user._id,
    });
    if (!request) {
      return fail(res, 404, "Collection request not found");
    }
    if (request.status === "PAID" || request.paymentStatus === "PAID") {
      return fail(res, 409, "This request is already paid");
    }
    if (
      request.status !== "AWAITING_PAYMENT" ||
      !["UNPAID", "PENDING", "FAILED"].includes(request.paymentStatus)
    ) {
      return fail(res, 404, "Payment is not available for this request");
    }
    if (!Number.isFinite(request.finalFee) || request.finalFee <= 0) {
      return fail(res, 409, "A valid final collection fee is required");
    }

    const stripe = getStripe();
    const paidPayment = await Payment.findOne({
      requestId: request._id,
      status: "PAID",
    }).lean();
    if (paidPayment) {
      const session = await stripe.checkout.sessions.retrieve(
        paidPayment.transactionId,
      );
      await markVerifiedPayment(session);
      return fail(res, 409, "This request is already paid");
    }

    let reusable = await getReusablePendingSession(stripe, request._id);
    if (reusable?.paid) {
      return fail(res, 409, "This request is already paid");
    }
    if (reusable?.invalid) {
      return fail(
        res,
        409,
        "The existing payment session could not be verified",
      );
    }
    if (reusable?.pending) {
      if (reusable.url) return res.json({ success: true, url: reusable.url });
      return fail(
        res,
        409,
        "A payment is still being confirmed. Please check again shortly.",
      );
    }

    const lockToken = crypto.randomBytes(16).toString("hex");
    const lockNow = new Date();
    const lockedRequest = await CollectionRequest.findOneAndUpdate(
      {
        _id: request._id,
        customerId: req.user._id,
        status: "AWAITING_PAYMENT",
        paymentStatus: { $in: ["UNPAID", "PENDING", "FAILED"] },
        $or: [
          { paymentSessionLockExpiresAt: null },
          { paymentSessionLockExpiresAt: { $exists: false } },
          { paymentSessionLockExpiresAt: { $lte: lockNow } },
        ],
      },
      {
        $set: {
          paymentSessionLockToken: lockToken,
          paymentSessionLockExpiresAt: new Date(
            lockNow.getTime() + 5 * 60 * 1000,
          ),
        },
      },
      { new: true },
    );
    if (!lockedRequest) {
      return fail(
        res,
        409,
        "A payment session is being prepared. Please retry in a moment.",
      );
    }

    try {
      reusable = await getReusablePendingSession(stripe, request._id);
      if (reusable?.paid) {
        return fail(res, 409, "This request is already paid");
      }
      if (reusable?.invalid) {
        return fail(
          res,
          409,
          "The existing payment session could not be verified",
        );
      }
      if (reusable?.pending) {
        if (reusable.url) {
          return res.json({ success: true, url: reusable.url });
        }
        return fail(
          res,
          409,
          "A payment is still being confirmed. Please check again shortly.",
        );
      }

      const clientUrl = (
        process.env.FRONTEND_URL ||
        process.env.CLIENT_URL ||
        "https://eco-pickup-client.vercel.app"
      ).replace(/\/$/, "");
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "bdt",
                unit_amount: Math.round(request.finalFee * 100),
                product_data: {
                  name: `EcoPickup collection ${request.requestNumber}`,
                },
              },
            },
          ],
          client_reference_id: req.user.id,
          metadata: {
            requestId: request._id.toString(),
            customerId: req.user.id,
          },
          payment_intent_data: {
            metadata: {
              requestId: request._id.toString(),
              customerId: req.user.id,
            },
          },
          success_url: `${clientUrl}/dashboard/payment/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${clientUrl}/dashboard/payment/cancel`,
        },
        { idempotencyKey: lockToken },
      );

      try {
        await Payment.create({
          requestId: request._id,
          customerId: req.user._id,
          transactionId: session.id,
          amount: request.finalFee,
          currency: "BDT",
          method: "Stripe",
          paymentIntentId: getPaymentIntentId(session) || null,
          status: "PENDING",
          sessionUrl: session.url,
          gatewayResponse: {},
        });
        const requestUpdate = await CollectionRequest.updateOne(
          {
            _id: request._id,
            customerId: req.user._id,
            status: "AWAITING_PAYMENT",
            paymentStatus: { $in: ["UNPAID", "PENDING", "FAILED"] },
            finalFee: request.finalFee,
            paymentSessionLockToken: lockToken,
          },
          {
            $set: {
              paymentStatus: "PENDING",
              paymentSessionId: session.id,
              updatedAt: new Date(),
            },
          },
        );
        if (requestUpdate.matchedCount === 0) {
          const latestRequest = await CollectionRequest.findById(request._id)
            .select("status paidTransactionId")
            .lean();
          const wasConfirmed =
            latestRequest?.status === "PAID" &&
            latestRequest.paidTransactionId === session.id;
          if (!wasConfirmed) {
            await Payment.updateOne(
              { transactionId: session.id, status: "PENDING" },
              { $set: { status: "FAILED", updatedAt: new Date() } },
            );
            await stripe.checkout.sessions.expire(session.id);
          }
          return fail(
            res,
            409,
            wasConfirmed ?
              "This payment was already confirmed. Refresh the request to see its status."
            : "The request changed while payment was being prepared. Please try again.",
          );
        }
      } catch (error) {
        try {
          await stripe.checkout.sessions.expire(session.id);
        } catch (expireError) {
          console.error(
            `Could not expire Stripe session ${session.id} after setup failed:`,
            expireError,
          );
        }
        throw error;
      }

      res.json({ success: true, url: session.url });
    } finally {
      await CollectionRequest.updateOne(
        { _id: request._id, paymentSessionLockToken: lockToken },
        {
          $unset: {
            paymentSessionLockToken: "",
            paymentSessionLockExpiresAt: "",
          },
        },
      );
    }
  } catch (error) {
    next(error);
  }
}

export async function getMyPaymentSession(req, res, next) {
  try {
    const sessionId =
      typeof req.params.sessionId === "string" ?
        req.params.sessionId.trim()
      : "";
    if (!sessionId || sessionId.length > 255) {
      return fail(res, 400, "Invalid payment session ID");
    }

    const payment = await Payment.findOne({
      transactionId: sessionId,
      customerId: req.user._id,
    });
    if (!payment) {
      return fail(res, 404, "Payment session not found");
    }

    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (!matchesPaymentSession(session, payment)) {
      return fail(res, 409, "Payment session details could not be verified");
    }
    if (session.payment_status === "paid") {
      const verified = await markVerifiedPayment(session);
      if (!verified) {
        return fail(res, 409, "Payment has not been verified for this request");
      }
    } else if (session.status === "expired") {
      await markFailedPayment(session);
    }

    const [latestPayment, request] = await Promise.all([
      Payment.findById(payment._id)
        .select(
          "transactionId paymentIntentId amount currency method status paidAt",
        )
        .lean(),
      CollectionRequest.findOne({
        _id: payment.requestId,
        customerId: req.user._id,
      })
        .select("requestNumber status paymentStatus")
        .lean(),
    ]);
    if (!request) {
      return fail(res, 404, "Collection request not found");
    }

    res.json({
      success: true,
      payment: latestPayment,
      request,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleStripeWebhook(req, res) {
  const signature = req.headers["stripe-signature"];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret) {
    return res.status(500).send("Stripe webhook is not configured");
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, signature, secret);
  } catch (error) {
    console.error("Stripe signature verification failed:", error.message);
    return res.status(400).send("Invalid signature");
  }

  try {
    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      await markVerifiedPayment(event.data.object);
    } else if (
      event.type === "checkout.session.expired" ||
      event.type === "checkout.session.async_payment_failed"
    ) {
      await markFailedPayment(event.data.object);
    }

    res.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing failed:", error);
    res.status(500).send("Webhook processing failed");
  }
}
