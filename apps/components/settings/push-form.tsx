"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  removePushSubscriptionAction,
  savePushSubscriptionAction
} from "@/app/actions/notifications";
import { Switch } from "@/components/ui/input";
import { useServerError } from "@/components/server-error";

/**
 * The one place a member turns push notifications on, and the only part of the forum that has
 * to know a service worker exists.
 *
 * A subscription belongs to this browser, not to the account: the switch shows what this
 * browser has, and turning it on somewhere else says nothing here. That is the honest reading
 * of what the browser will actually do, and pretending otherwise would leave someone waiting
 * for notifications that go to a laptop they left at home.
 */
export function PushForm({ vapidPublicKey }: { vapidPublicKey: string }) {
  const t = useTranslations("settings");
  const serverError = useServerError();
  const [supported, setSupported] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setSupported(false);
      return;
    }

    void navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setEnabled(Boolean(subscription)));
  }, []);

  function enable() {
    startTransition(async () => {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        // A refusal is remembered by the browser and cannot be asked again from here, so the
        // message has to say where the decision now lives.
        toast.error(t("pushDenied"));
        return;
      }

      // `updateViaCache: "none"` keeps the worker script itself out of the HTTP cache. Without
      // it the browser may check for a new worker against a cached copy of the old one, which is
      // how a worker becomes unrecallable: the file that would replace it is never read.
      const registration = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none"
      });
      await navigator.serviceWorker.ready;

      const subscription = await registration.pushManager.subscribe({
        // Every browser requires this: a push may only result in a notification the person
        // sees. Silent background pushes are not on offer.
        userVisibleOnly: true,
        applicationServerKey: decodeKey(vapidPublicKey)
      });

      const keys = subscription.toJSON().keys;
      if (!keys?.p256dh || !keys.auth) {
        toast.error(t("pushFailed"));
        return;
      }

      const result = await savePushSubscriptionAction({
        endpoint: subscription.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: navigator.userAgent.slice(0, 255)
      });

      if (!result.ok) {
        await subscription.unsubscribe();
        toast.error(serverError(result.error));
        return;
      }

      setEnabled(true);
      toast.success(t("pushEnabled"));
    });
  }

  function disable() {
    startTransition(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();

      if (subscription) {
        // The browser first, the forum second: an endpoint the browser still holds but the
        // forum has forgotten is a notification nobody can turn off.
        await subscription.unsubscribe();
        await removePushSubscriptionAction(subscription.endpoint);
      }

      setEnabled(false);
    });
  }

  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="text-sm font-medium">{t("push")}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {supported ? t("pushHint") : t("pushUnsupported")}
        </span>
      </span>
      <Switch
        checked={enabled}
        disabled={!supported || pending}
        onCheckedChange={(value) => (value ? enable() : disable())}
      />
    </label>
  );
}

/**
 * The VAPID key travels as base64url and has to reach `subscribe` as bytes. Padding is put
 * back because `atob` will not take a string without it.
 */
function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const padded = (key + "=".repeat((4 - (key.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
