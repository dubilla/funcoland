/** @jest-environment node */
import { randomUUID } from "crypto";
import { POST } from "../route";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcrypt";
import { createMockRequest } from "@/lib/test/apiTestUtils";

jest.mock("@prisma/client", () => {
  const client = { user: { findUnique: jest.fn(), create: jest.fn() } };
  return { PrismaClient: jest.fn(() => client) };
});
jest.mock("bcrypt", () => ({ hash: jest.fn() }));

it("registers a user using only the user model and omits the password from the response", async () => {
  const prisma = PrismaClient.mock.results[0].value;
  const user = { id: randomUUID(), name: "Player", email: "player@example.com", password: "hashed" };
  prisma.user.findUnique.mockResolvedValue(null);
  prisma.user.create.mockResolvedValue(user);
  hash.mockResolvedValue("hashed");

  const response = await POST(createMockRequest("POST", {
    body: { name: user.name, email: user.email, password: "test-password" },
  }));

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({
    user: { id: user.id, name: user.name, email: user.email },
    message: "User created successfully",
  });
  expect(prisma.user.create).toHaveBeenCalledWith({
    data: { name: user.name, email: user.email, password: "hashed" },
  });
});
