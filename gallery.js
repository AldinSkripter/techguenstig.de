const sharp = require("sharp"),
  multer = require("multer"),
  fs = require("node:fs");
module.exports = function gallery({ app, check, random }) {
  fs.mkdirSync("data/products", { recursive: true });
  const upload = multer({
    limits: { fileSize: 5 * 1024 * 1024, files: 6, fields: 1 },
  }).array("photos", 6);
  app.post("/admin/photos", (req, res, next) =>
    upload(req, res, async (err) => {
      try {
        check(
          !err && req.files?.length,
          "Bis zu sechs Bilder mit höchstens 5 MB je Foto auswählen",
        );
        const paths = [];
        for (const file of req.files) {
          const image = sharp(file.buffer, { limitInputPixels: 40000000 });
          const info = await image.metadata();
          check(["jpeg", "webp", "png"].includes(info.format));
          const name =
            require("node:crypto")
              .createHash("sha256")
              .update(file.buffer)
              .digest("hex")
              .slice(0, 48) + ".webp";
          await image
            .rotate()
            .resize({
              width: 1800,
              height: 1800,
              fit: "inside",
              withoutEnlargement: true,
            })
            .webp({ quality: 90 })
            .toFile("data/products/" + name);
          paths.push("/photos/" + name);
        }
        res.json(paths);
      } catch (e) {
        next(e);
      }
    }),
  );
};
