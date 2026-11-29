import { Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { buildPostSearchText } from '~infrastructure/database/drizzle/search-text';

const logger = new Logger('BackfillSearchText');
const BATCH_SIZE = 100;
const MIN_UUID = '00000000-0000-0000-0000-000000000000';

type PostRowForSearch = { id: string; title: string; content: string };

/**
 * Điền search_text cho các bài chưa có (bài tạo trước bước 5).
 * Chỉ động vào dòng search_text = '' và không đổi updated_at, nên chạy lại nhiều lần vẫn an toàn.
 */
async function backfill() {
  const dbUrl = process.env.DB_URL;
  if (!dbUrl) {
    logger.error('DB_URL is required');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: dbUrl });
  let updated = 0;
  let lastId = MIN_UUID;

  try {
    while (true) {
      const { rows } = await pool.query<PostRowForSearch>(
        `SELECT id, title, content FROM posts WHERE search_text = '' AND id > $1 ORDER BY id LIMIT $2`,
        [lastId, BATCH_SIZE],
      );
      if (rows.length === 0) {
        break;
      }

      for (const row of rows) {
        await pool.query('UPDATE posts SET search_text = $1 WHERE id = $2', [
          buildPostSearchText(row.title, row.content),
          row.id,
        ]);
      }

      updated += rows.length;
      lastId = rows[rows.length - 1].id;
      logger.log(`Updated ${updated} posts so far...`);
    }
    logger.log(`Done: ${updated} posts updated`);
  } catch (error) {
    logger.error('Backfill failed:', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

backfill();
