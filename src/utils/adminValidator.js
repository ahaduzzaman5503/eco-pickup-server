export function validateCategoryInput(body = {}) {
  const errors = {};
  const data = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 100) {
    errors.name = "Category name must be 2 to 100 characters";
  } else {
    data.name = name;
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 10 || description.length > 1000) {
    errors.description = "Description must be 10 to 1000 characters";
  } else {
    data.description = description;
  }

  const image = typeof body.image === "string" ? body.image.trim() : "";
  if (!image || image.length > 500) {
    errors.image = "A valid category image is required";
  } else {
    data.image = image;
  }

  const pricePerKg = Number(body.pricePerKg);
  if (!Number.isFinite(pricePerKg) || pricePerKg < 0) {
    errors.pricePerKg = "Price per kg must be zero or greater";
  } else {
    data.pricePerKg = pricePerKg;
  }

  if (
    !Array.isArray(body.acceptedWasteExamples) ||
    body.acceptedWasteExamples.length === 0 ||
    body.acceptedWasteExamples.some(
      (item) => typeof item !== "string" || item.trim().length === 0
    )
  ) {
    errors.acceptedWasteExamples =
      "Add at least one accepted waste example";
  } else {
    data.acceptedWasteExamples = body.acceptedWasteExamples.map((item) =>
      item.trim()
    );
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.active = "Active must be true or false";
    } else {
      data.active = body.active;
    }
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}

export function validateAreaInput(body = {}) {
  const errors = {};
  const data = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 100) {
    errors.name = "Area name must be 2 to 100 characters";
  } else {
    data.name = name;
  }

  const city = typeof body.city === "string" ? body.city.trim() : "";
  if (city.length < 2 || city.length > 100) {
    errors.city = "City must be 2 to 100 characters";
  } else {
    data.city = city;
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 5 || description.length > 1000) {
    errors.description = "Description must be 5 to 1000 characters";
  } else {
    data.description = description;
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.active = "Active must be true or false";
    } else {
      data.active = body.active;
    }
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}

export function validateOperatorInput(
  body = {},
  { create = false, partial = false } = {}
) {
  const errors = {};
  const data = {};
  const shouldCheck = (key) => !partial || body[key] !== undefined;

  if (shouldCheck("name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 60) {
      errors.name = "Name must be 2 to 60 characters";
    } else {
      data.name = name;
    }
  }

  if (shouldCheck("phone")) {
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (create && !phone) {
      errors.phone = "Phone number is required";
    } else if (phone && !/^[+0-9()\-\s]{7,20}$/.test(phone)) {
      errors.phone = "Enter a valid phone number";
    } else {
      data.phone = phone;
    }
  }

  if (create || shouldCheck("email")) {
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      errors.email = "Enter a valid email address";
    } else {
      data.email = email;
    }
  }

  if (create) {
    const password = typeof body.password === "string" ? body.password : "";
    if (
      password.length < 8 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      errors.password =
        "Password must be 8 characters with uppercase, lowercase and a number";
    } else {
      data.password = password;
    }
  }

  if (shouldCheck("active") && body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.active = "Active must be true or false";
    } else {
      data.active = body.active;
    }

  }

  if (
    partial &&
    Object.keys(data).length === 0 &&
    Object.keys(errors).length === 0
  ) {
    errors.general = "No valid operator fields provided";
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  };
}
