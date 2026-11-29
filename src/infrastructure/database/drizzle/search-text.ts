const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Chuẩn hóa để tìm không dấu: bỏ dấu, đ -> d, chữ thường, gộp khoảng trắng.
 * Dùng cho cả dữ liệu lưu (search_text) và từ khóa tìm, để hai bên luôn cùng dạng.
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildPostSearchText(title: string, content: string): string {
  return normalizeSearchText(`${title} ${content}`);
}
