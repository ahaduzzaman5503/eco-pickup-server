const SYSTEM_INSTRUCTION =
  "You are the EcoPickup recycling assistant. Explain waste categories, " +
  "recycling, accepted waste, collection requests, and waste reduction tips. " +
  "Never invent collection records, payment information, platform statistics, " +
  "or user-specific data. For account-specific information, tell the user to " +
  "check their dashboard.";

export async function chat(req, res, next) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        message: "AI assistant is not configured",
      });
    }

    const messages = Array.isArray(req.body?.messages)
      ? req.body.messages.slice(-20)
      : [];
    if (messages.length === 0) {
      return res.status(400).json({
        success: false,
        message: "A message is required",
      });
    }

    const contents = messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [
        {
          text:
            typeof message.text === "string"
              ? message.text.slice(0, 4000)
              : "",
        },
      ],
    }));

    const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_INSTRUCTION }],
          },
          contents,
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 700,
          },
        }),
      }
    );

    const result = await response.json();
    if (!response.ok) {
      console.error("Gemini API error:", result?.error?.message);
      return res.status(502).json({
        success: false,
        message: "AI assistant is temporarily unavailable",
      });
    }

    const text = result?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();
    if (!text) {
      return res.status(502).json({
        success: false,
        message: "AI assistant returned an empty response",
      });
    }

    res.json({ success: true, text });
  } catch (error) {
    next(error);
  }
}
