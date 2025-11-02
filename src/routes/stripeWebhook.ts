// src/routes/stripeWebhook.ts
import { FastifyInstance } from "fastify";
import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-10-29.clover",
});

export async function stripeWebhook(app: FastifyInstance) {
  app.post("/webhook/stripe", async (request, reply) => {
    const sig = request.headers["stripe-signature"];
    const rawBody = request.rawBody;
    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(
        rawBody!,
        sig!,
        process.env.STRIPE_WEBHOOK_SECRET!
      );
    } catch (err) {
      console.error("⚠️ Webhook signature verification failed:", err);
      return reply.code(400).send(`Webhook Error: ${(err as Error).message}`);
    }

    switch (event.type) {
      case "checkout.session.completed":
        const session = event.data.object as Stripe.Checkout.Session;
        console.log("💰 Pagamento recebido para a sessão:", session.id);

        // // Exemplo: Atualiza o pedido no banco
        // await prisma.order.update({
        //   where: { stripeSessionId: session.id },
        //   data: {
        //     status: "PAID",
        //     paymentIntent: session.payment_intent as string,
        //   },
        // });
        // console.log("💰 Pagamento confirmado!");
        break;

      default:
        console.log(`Unhandled event type ${event.type}`);
    }

    reply.code(200).send({ received: true });
  });
}
