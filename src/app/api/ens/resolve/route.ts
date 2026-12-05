import { NextRequest, NextResponse } from 'next/server';
import { resolveFullEnsSwarmDirectory } from '@/ens/resolver';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const parentDomain = searchParams.get('domain')?.trim() || undefined;
    const bypassCache = searchParams.get('fresh') !== '0';

    const directory = await resolveFullEnsSwarmDirectory({
      parentDomain,
      bypassCache,
    });

    return NextResponse.json({
      ok: true,
      directory,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to resolve ENSv2 governance directory from Sepolia',
      },
      { status: 500 }
    );
  }
}
