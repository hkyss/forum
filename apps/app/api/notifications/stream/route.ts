import { subscribe } from "@/lib/realtime/hub";
import { unreadCount } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * The notification stream for the bell. SSE rather than a WebSocket: there is one direction,
 * the browser reconnects by itself, and any reverse proxy survives it.
 */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer.user) {
    return new Response("Sign-in required", { status: 401 });
  }

  const userId = viewer.user.id;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // The connection was already closed by the reader.
        }
      };

      send({ unread: await unreadCount(viewer) });

      const unsubscribe = await subscribe((event) => {
        if (event.kind === "notification" && event.userId === userId) {
          send({ unread: event.unread });
        }
      });

      // A comment every 25 seconds stops a proxy timing an idle connection out.
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, 25_000);

      request.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // nginx buffers responses by default, and without this the stream never arrives.
      "X-Accel-Buffering": "no"
    }
  });
}
