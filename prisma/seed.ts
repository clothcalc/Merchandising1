import 'dotenv/config';
import { PrismaClient } from 'gmms-prisma-sqlite';
import { seedAll } from './seed-runtime';

async function main() {
  const prisma = new PrismaClient({
    datasourceUrl: process.env.DIRECT_URL ?? process.env.DATABASE_URL
  });
  try {
    await seedAll(prisma);
    console.log('Seed complete: permissions, features, plans, access policies and platform admin.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('Seed failed', error);
  process.exit(1);
});
