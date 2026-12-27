ALTER TABLE "UserGame" ADD COLUMN "backlogPosition" INTEGER;

CREATE INDEX "UserGame_userId_backlogPosition_idx" ON "UserGame"("userId", "backlogPosition");
