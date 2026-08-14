import { subscribe } from "@/lib/realtime/hub";
import { unreadCount } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Поток уведомлений для колокольчика. SSE, а не WebSocket: направление одно,
 * переподключение браузер делает сам, и любой обратный прокси это переживает.
 */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer.user) {
    return new Response("Требуется вход", { status: 401 });
  }

  const userId = viewer.user.id;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          // Соединение уже закрыто читателем.
        }
      };

      send({ unread: await unreadCount(viewer) });

      const unsubscribe = await subscribe((event) => {
        if (event.kind === "notification" && event.userId === userId) {
          send({ unread: event.unread });
        }
      });

      // Комментарий каждые 25 секунд не даёт прокси закрыть простаивающее
      // соединение по таймауту.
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
          // Уже закрыт.
        }
      });
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // nginx буферизует ответы по умолчанию, и без этого поток не доедет.
      "X-Accel-Buffering": "no"
    }
  });
}
