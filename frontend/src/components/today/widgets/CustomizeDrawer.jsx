import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import client from "../../../api/client";
import { useAuth } from "../../../contexts/AuthContext";
import { ChevronDownIcon } from "../../icons";
import { Button, Checkbox, Drawer, GLASS_FOCUS, cx } from "../../ui";
import { resolveWidgets } from "./widgetConfig";

/*
 * Customize drawer for Today's Bento widget board:
 * - Uses ui/Drawer (Radix Dialog + useFocusRestore) so closing via Escape,
 *   Close button or backdrop returns focus to the Customize control.
 * - Side="right" from md (768px) and side="bottom" on phones.
 * - Saves only `{ today_widgets }`; the server merges preferences key by key,
 *   so menu_position and every other saved preference survive a save or reset.
 */

function useIsWide() {
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(min-width: 768px)")?.matches),
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(min-width: 768px)");
    if (!mq) return undefined;
    const onChange = (e) => setWide(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return wide;
}

const MOVE_BTN =
  "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line-soft " +
  "bg-transparent text-fg-2 transition-colors hover:border-line hover:text-fg " +
  `disabled:cursor-not-allowed disabled:opacity-35 ${GLASS_FOCUS}`;

function CustomizeForm({ user, onClose }) {
  const { t } = useTranslation();
  const { refreshUser } = useAuth();
  const initial = resolveWidgets(user);
  const [order, setOrder] = useState(initial.order);
  const [hidden, setHidden] = useState(() => new Set(initial.hidden));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const toggle = (id) => {
    setError(false);
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    setError(false);
    setOrder((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const persist = async (todayWidgetsValue) => {
    setSaving(true);
    setError(false);
    try {
      // The server merges preferences key by key: send only today_widgets so a
      // newer menu_position saved elsewhere is never overwritten from here.
      await client.patch("/users/me/", { preferences: { today_widgets: todayWidgetsValue } });
    } catch {
      setError(true);
      setSaving(false);
      return;
    }
    // The layout is saved; a failed refresh is not a failed save.
    try {
      if (typeof refreshUser === "function") await refreshUser();
    } catch {
      // The next page load picks the saved layout up.
    }
    setSaving(false);
    onClose();
  };

  const handleSave = () => {
    persist({
      order,
      hidden: order.filter((id) => hidden.has(id)),
    });
  };

  const handleReset = () => {
    persist(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <ol role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        {order.map((id, idx) => {
          const shown = !hidden.has(id);
          const name = t(`today.customize.widgets.${id}.title`);
          const hint = t(`today.customize.widgets.${id}.hint`);
          return (
            <li
              key={id}
              className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-line-soft bg-(--sheet-fill) px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <Checkbox
                  checked={shown}
                  onChange={() => toggle(id)}
                  disabled={saving}
                  label={name}
                />
                <p className="m-0 pl-8 text-caption text-fg-3">{hint}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => move(idx, -1)}
                  disabled={saving || idx === 0}
                  aria-label={t("today.customize.moveUp", { widget: name })}
                  className={MOVE_BTN}
                >
                  <ChevronDownIcon size={16} className="rotate-180" />
                </button>
                <button
                  type="button"
                  onClick={() => move(idx, 1)}
                  disabled={saving || idx === order.length - 1}
                  aria-label={t("today.customize.moveDown", { widget: name })}
                  className={MOVE_BTN}
                >
                  <ChevronDownIcon size={16} />
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      {error ? (
        <p role="alert" className="m-0 text-small text-err">
          {t("today.customize.saveError")}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3">
        <Button type="button" variant="quiet" onClick={handleReset} disabled={saving}>
          {t("today.customize.reset")}
        </Button>
        <Button type="button" variant="primary" onClick={handleSave} disabled={saving}>
          {t(saving ? "today.customize.saving" : "today.customize.save")}
        </Button>
      </div>
    </div>
  );
}

export function CustomizeDrawer({ open, onOpenChange, user }) {
  const { t } = useTranslation();
  const wide = useIsWide();

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      side={wide ? "right" : "bottom"}
      title={t("today.customize.title")}
      description={t("today.customize.description")}
    >
      {open ? <CustomizeForm user={user} onClose={() => onOpenChange(false)} /> : null}
    </Drawer>
  );
}

export default CustomizeDrawer;
