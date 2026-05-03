import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { QuizSteg } from "./QuizSteg";

describe("<QuizSteg placeholder />", () => {
  afterEach(() => cleanup());
  it("matcher snapshot for placeholder-variant", () => {
    const { container } = render(<QuizSteg variant="placeholder" />);
    expect(container.firstChild).toMatchSnapshot();
  });
});
