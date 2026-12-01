package main

import (
	"os"
	"strings"

	"github.com/gofiber/fiber/v2"
	trinsic_api "github.com/trinsic-id/sdk-go-api/v3"
)

func DirectRoutes(app *fiber.App, api *trinsic_api.APIClient) {
	app.Get("/direct", func(c *fiber.Ctx) error {
		return c.Redirect("/direct.html")
	})

	app.Post("/create-direct-session/:provider", func(c *fiber.Ctx) error {
		provider := c.Params("provider")
		redirectUrl := c.Query("redirectUrl")
		fallbackToTrinsicUI := c.Query("fallbackToTrinsicUI") == "true"
		capabilities := strings.Split(c.Query("capabilities"), ",")
		verificationProfileId := os.Getenv("TRINSIC_VERIFICATION_PROFILE_ID")
		// Convert []string to []trinsic_api.IntegrationCapability
		var integrationCapabilities []trinsic_api.IntegrationCapability
		for _, c := range capabilities {
			integrationCapabilities = append(integrationCapabilities, trinsic_api.IntegrationCapability(c))
		}

		// Create request
		req := trinsic_api.CreateDirectProviderSessionRequest{
			RedirectUrl:                          *trinsic_api.NewNullableString(&redirectUrl),
			Provider:                             provider,
			Capabilities:                         integrationCapabilities,
			FallbackToHostedUI:                   *trinsic_api.NewNullableBool(&fallbackToTrinsicUI),
			VerificationProfileId:                verificationProfileId,
			EnableRedirectBackwardsCompatibility: false,
		}

		// Call API
		opts := api.SessionsAPI.CreateDirectProviderSession(c.Context()).
			CreateDirectProviderSessionRequest(req)

		result, response, err := opts.Execute()
		if err != nil {
			return upstreamError(response, err)
		}

		return c.JSON(result)
	})

	app.Post("/refresh-content/:sessionId", func(c *fiber.Ctx) error {
		sessionId := c.Params("sessionId")

		// Parse request body
		var requestPayload struct {
			ResultsAccessKey string `json:"resultsAccessKey"`
		}
		if err := c.BodyParser(&requestPayload); err != nil {
			return c.Status(400).JSON(fiber.Map{"error": "Invalid request body"})
		}

		// Create request
		request := trinsic_api.RefreshStepContentRequest{
			ResultsAccessKey: requestPayload.ResultsAccessKey,
		}

		req := api.SessionsAPI.RefreshStepContent(c.Context(), sessionId).RefreshStepContentRequest(request)
		data, response, err := req.Execute()

		if err != nil {
			return upstreamError(response, err)
		}

		return c.JSON(data)
	})

	app.Post("/poll-results/:sessionId", func(c *fiber.Ctx) error {
		sessionId := c.Params("sessionId")

		// Parse request body
		var requestPayload struct {
			ResultsAccessKey string  `json:"resultsAccessKey"`
			RedirectToken    *string `json:"redirectToken"`
		}
		if err := c.BodyParser(&requestPayload); err != nil {
			return c.Status(400).JSON(fiber.Map{"error": "Invalid request body"})
		}

		// Create request
		request := trinsic_api.GetSessionResultRequest{
			ResultsAccessKey: requestPayload.ResultsAccessKey,
		}

		if requestPayload.RedirectToken != nil {
			request.SetRedirectToken(*requestPayload.RedirectToken)
		}

		req := api.SessionsAPI.GetSessionResult(c.Context(), sessionId).GetSessionResultRequest(request)
		data, response, err := req.Execute()

		if err != nil {
			return upstreamError(response, err)
		}

		return c.JSON(data)
	})
}
