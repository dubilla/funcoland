-- CreateTable
CREATE TABLE "System" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "System_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserGameSystem" (
    "userGameId" TEXT NOT NULL,
    "systemId" TEXT NOT NULL,

    CONSTRAINT "UserGameSystem_pkey" PRIMARY KEY ("userGameId","systemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "System_userId_name_key" ON "System"("userId", "name");

-- CreateIndex
CREATE INDEX "UserGameSystem_systemId_idx" ON "UserGameSystem"("systemId");

-- AddForeignKey
ALTER TABLE "System" ADD CONSTRAINT "System_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGameSystem" ADD CONSTRAINT "UserGameSystem_userGameId_fkey" FOREIGN KEY ("userGameId") REFERENCES "UserGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGameSystem" ADD CONSTRAINT "UserGameSystem_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "System"("id") ON DELETE CASCADE ON UPDATE CASCADE;

