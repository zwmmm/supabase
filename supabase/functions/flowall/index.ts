// Follow this setup guide to integrate the Deno language server with your editor:
// https://deno.land/manual/getting_started/setup_your_environment
// This enables autocomplete, go to definition, etc.

// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// 自定义错误类
class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Wallpaper 类型定义
interface Wallpaper {
  id: string;
  moewalls_id: string;
  name: string;
  name_zh?: string;
  description?: string;
  cover_url: string;
  preview_url: string;
  video_url: string;
}

// 分页参数验证
function validatePagination(page: number, limit: number) {
  const validPage = Number.isFinite(page) && page > 0 ? page : 1;
  const validLimit = Number.isFinite(limit) && limit > 0 && limit <= 100
    ? limit
    : 10;

  return { page: validPage, limit: validLimit };
}

// 搜索查询清洗
function sanitizeSearchQuery(query: string | null): string {
  if (!query) return "";

  // 移除特殊字符，只保留字母、数字、空格和常见标点
  return query
    .trim()
    .replace(/[^\w\s\u4e00-\u9fa5\-_.]/g, "")
    .slice(0, 100); // 限制最大长度
}

// 初始化 Supabase 客户端
const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_ANON_KEY") ?? "",
);

Deno.serve(async (req: Request) => {
  try {
    // 解析 URL 参数
    const url = new URL(req.url);
    const rawPage = Number(url.searchParams.get("page"));
    const rawLimit = Number(url.searchParams.get("limit"));
    const searchQuery = url.searchParams.get("search");

    // 验证和清洗输入
    const { page, limit } = validatePagination(rawPage, rawLimit);
    const search = sanitizeSearchQuery(searchQuery);

    const offset = (page - 1) * limit;

    // 构建查询
    let dbQuery = supabase
      .from("wallpapers")
      .select("id, moewalls_id, name, name_zh, description, cover_url, preview_url, video_url", { count: "exact" })
      .eq("status", "active");

    // 搜索过滤 (使用 search_vector 全文搜索)
    if (search) {
      dbQuery = dbQuery.textSearch("search_vector", search, {
        type: "websearch",
        config: "simple",
      });
    }

    // 分页
    dbQuery = dbQuery.range(offset, offset + limit - 1);

    const { data, error, count } = await dbQuery;

    if (error) {
      console.error("数据库查询错误:", error);
      throw new ApiError(500, "查询失败", "DB_QUERY_ERROR");
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          items: data as Wallpaper[],
          pagination: {
            page,
            limit,
            total: count || 0,
            totalPages: Math.ceil((count || 0) / limit),
          },
        },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  } catch (error) {
    console.error("请求处理错误:", error);

    if (error instanceof ApiError) {
      return new Response(
        JSON.stringify({
          success: false,
          error: {
            message: error.message,
            code: error.code,
          },
        }),
        {
          status: error.statusCode,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: {
          message: "服务器内部错误",
          code: "INTERNAL_SERVER_ERROR",
        },
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }
});

/* To invoke locally:

  1. Run `supabase start` (see: https://supabase.com/docs/reference/cli/supabase-start)
  2. Make an HTTP request:

  curl -i --location --request GET 'http://127.0.0.1:54321/functions/v1/flowall?page=1&limit=10&search=nature' \
    --header 'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

*/
