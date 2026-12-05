"use client";
import { useRef } from "react";
import { request, ErrorLine, useAction } from "./ui";
export function RegistryIcon({ item, type }) {
  return item?.icon ? (
    <img
      alt=""
      width="28"
      height="28"
      className="registry-icon"
      src={"/api/v1/" + type + "/" + item.id + "/icon?v=" + item.icon}
    />
  ) : null;
}
export function IconEditor({ item, type, refresh }) {
  const file = useRef(null),
    { run, busy, error } = useAction();
  const path = type + "/" + item.id + "/icon";
  async function upload(f) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type))
      throw Error("Choose a PNG, JPEG, or WebP image.");
    const img = await createImageBitmap(f);
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const scale = 96 / Math.max(img.width, img.height),
      w = img.width * scale,
      h = img.height * scale;
    canvas.getContext("2d").drawImage(img, (96 - w) / 2, (96 - h) / 2, w, h);
    img.close();
    await request(path, "PUT", {
      image: canvas.toDataURL("image/png").split(",")[1],
    });
    await refresh();
  }
  return (
    <div className="icon-editor">
      <input
        hidden
        aria-label="Choose icon image"
        type="file"
        ref={file}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = e.target.files[0];
          e.target.value = "";
          if (f) run(() => upload(f));
        }}
      />
      <button
        className="secondary"
        disabled={busy}
        onClick={() => file.current.click()}
      >
        {item.icon ? "Change icon" : "Add icon"}
      </button>
      {item.icon && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await request(path, "DELETE");
              await refresh();
            })
          }
        >
          Remove icon
        </button>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
