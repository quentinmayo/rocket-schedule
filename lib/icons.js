import sharp from "sharp";
import { createHash } from "node:crypto";

export async function normalizeIcon(value) {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value) ||
    value.length > 62000
  )
    throw Error("Invalid image");
  const input = Buffer.from(value, "base64");
  const image = sharp(input, { limitInputPixels: 4194304, failOn: "error" });
  const meta = await image.metadata();
  if (!["png", "jpeg", "webp"].includes(meta.format))
    throw Error("Unsupported format");
  const png = await image
    .rotate()
    .resize(96, 96, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  return {
    data: png.toString("base64"),
    revision: createHash("sha256").update(png).digest("hex").slice(0, 24),
  };
}
