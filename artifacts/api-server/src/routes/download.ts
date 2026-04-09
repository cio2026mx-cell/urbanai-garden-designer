import { Router } from "express";
import path from "path";
import fs from "fs";

const router = Router();

// The archive lives next to package.json (project root for this artifact)
const ARCHIVE_PATH = path.resolve(process.cwd(), "garden-designer-source.tar.gz");

router.get("/source", (_req, res) => {
  if (!fs.existsSync(ARCHIVE_PATH)) {
    res.status(404).json({ error: "Archive not found", path: ARCHIVE_PATH });
    return;
  }
  res.setHeader("Content-Type", "application/gzip");
  res.setHeader("Content-Disposition", 'attachment; filename="garden-designer-source.tar.gz"');
  res.setHeader("Content-Length", fs.statSync(ARCHIVE_PATH).size);
  fs.createReadStream(ARCHIVE_PATH).pipe(res);
});

export default router;
