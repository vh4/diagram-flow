export {};

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      authUser?: {
        id: string;
        name: string;
        email: string;
        image: string | null;
      };
    }
  }
}
