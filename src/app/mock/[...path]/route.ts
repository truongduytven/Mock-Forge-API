import { execute } from "@/lib/runtime";
import { noBody } from "@/lib/model";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
async function handle(req: Request) {
  const { status, headers, raw } = await execute(req);
  return new Response(noBody(req.method, status) || !raw ? null : raw, {
    status,
    headers,
  });
}
export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as HEAD,
  handle as OPTIONS,
};
